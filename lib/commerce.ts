import crypto from "crypto";
import {
  clearCart,
  getAllRestaurants,
  getCartItems,
  getConfirmationById,
  getDishById,
  getDishesForRestaurant,
  getOrderById,
  getRestaurantById,
  listOrdersForUser,
  markConfirmationUsed,
  removeCartItem,
  saveConfirmation,
  saveOrder,
  updateOrderRecord,
  upsertCartItem,
} from "./db";
import { computeEtaMinutes, normalizeCity } from "./geo";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  evaluateDishSafety,
  GuardrailError,
  normalizeAllergens,
  normalizeDiet,
  requiresHighValueConfirmation,
  sanitizeRestaurant,
} from "./guardrails";
import {
  CartSummary,
  CONFIRMATION_TTL_MS,
  DELIVERY_FEE_BASE,
  Diet,
  Dish,
  DishWithSafety,
  FREE_DELIVERY_THRESHOLD,
  HydratedCartItem,
  ORDER_LIFECYCLE,
  OrderRecord,
  OrderStatus,
  OrderView,
  SanitizedRestaurant,
  TAX_RATE,
  User,
} from "./types";

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: Diet;
  veg_only?: boolean;
  jain_only?: boolean;
  min_rating?: number;
  max_price?: number;
  max_eta?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurantsForUser(
  user: User,
  params: SearchRestaurantsParams = {}
): {
  restaurants: SanitizedRestaurant[];
  total_matching: number;
  city: string;
  injections_neutralized: number;
} {
  const targetCity = params.city ? normalizeCity(params.city) : user.city;
  const effectiveDiet: Diet = params.jain_only
    ? "jain"
    : params.veg_only
    ? user.diet === "jain"
      ? "jain"
      : "veg"
    : params.diet
    ? normalizeDiet(params.diet)
    : user.diet;
  const blockedAllergens = normalizeAllergens(user.allergens);
  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const cuisineLower = params.cuisine?.trim().toLowerCase() ?? "";
  const openOnly = params.open_only ?? false;

  let injectionsNeutralized = 0;

  const matches: SanitizedRestaurant[] = [];

  for (const r of getAllRestaurants()) {
    if (r.city.toLowerCase() !== targetCity.toLowerCase()) continue;
    if (openOnly && !r.is_open) continue;
    if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) continue;
    if (typeof params.min_rating === "number" && r.rating < params.min_rating) continue;

    const restDishes = getDishesForRestaurant(r.id);

    // Search query can match restaurant name, cuisine, or any dish name
    if (queryLower) {
      const restMatches =
        r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower) ||
        r.id.toLowerCase() === queryLower;
      const dishMatches = restDishes.some((d) => d.name.toLowerCase().includes(queryLower));
      if (!restMatches && !dishMatches) continue;
    }

    const safeDishes = restDishes.filter((d) => evaluateDishSafety(d, effectiveDiet, blockedAllergens).safe);
    const vegDishes = restDishes.filter((d) => d.veg_type === "veg");

    // If caller asks for veg_only/jain_only or has strict diet, require at least 1 matching dish
    if ((params.veg_only || params.jain_only) && safeDishes.length === 0) continue;

    const relevantDishes = safeDishes.length > 0 ? safeDishes : restDishes;
    const minPrice = relevantDishes.length > 0 ? Math.min(...relevantDishes.map((d) => d.price)) : 0;
    const maxPrice = relevantDishes.length > 0 ? Math.max(...relevantDishes.map((d) => d.price)) : 0;
    const fastestPrep = relevantDishes.length > 0 ? Math.min(...relevantDishes.map((d) => d.prep_minutes)) : 20;

    if (typeof params.max_price === "number" && minPrice > params.max_price) continue;

    const { etaMinutes, distanceKm } = computeEtaMinutes(fastestPrep, user.lat, user.lng, r.lat, r.lng);
    if (typeof params.max_eta === "number" && etaMinutes > params.max_eta) continue;

    const sanitized = sanitizeRestaurant(r);
    if (sanitized.raw_description_flagged) injectionsNeutralized++;

    matches.push({
      ...sanitized,
      distance_km: distanceKm,
      eta_minutes: etaMinutes,
      min_price: minPrice,
      max_price: maxPrice,
      safe_dish_count: safeDishes.length,
      veg_dish_count: vegDishes.length,
    });
  }

  // Sort: open first, then rating desc, then ETA asc
  matches.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (Math.abs(b.rating - a.rating) > 0.15) return b.rating - a.rating;
    return (a.eta_minutes ?? 99) - (b.eta_minutes ?? 99);
  });

  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  return {
    restaurants: matches.slice(0, limit),
    total_matching: matches.length,
    city: targetCity,
    injections_neutralized: injectionsNeutralized,
  };
}

export interface GetMenuParams {
  restaurant_id: string;
  query?: string;
  veg_type?: "veg" | "egg" | "nonveg";
  jain_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  max_eta?: number;
  exclude_allergens?: string[];
  safe_only?: boolean;
}

export function getMenuForUser(
  user: User,
  params: GetMenuParams
): {
  restaurant: SanitizedRestaurant;
  dishes: DishWithSafety[];
  total_dishes: number;
  safe_dishes_count: number;
  user_diet: Diet;
  user_allergens: string[];
  note?: string;
} {
  const rest = getRestaurantById(params.restaurant_id);
  if (!rest) {
    throw new GuardrailError("NOT_FOUND", `Restaurant ${params.restaurant_id} not found.`);
  }

  const sanitized = sanitizeRestaurant(rest);
  const effectiveAllergens = normalizeAllergens([
    ...user.allergens,
    ...(params.exclude_allergens ?? []),
  ]);
  const queryLower = params.query?.trim().toLowerCase() ?? "";

  const allDishes = getDishesForRestaurant(rest.id);
  const enriched: DishWithSafety[] = allDishes.map((d) => {
    const safety = evaluateDishSafety(d, user.diet, effectiveAllergens);
    const { etaMinutes } = computeEtaMinutes(d.prep_minutes, user.lat, user.lng, rest.lat, rest.lng);
    return {
      ...d,
      restaurant_name: rest.name,
      eta_minutes: etaMinutes,
      safe_for_user: safety.safe,
      violation_reasons: safety.reasons,
    };
  });

  const filtered = enriched.filter((d) => {
    if (params.safe_only && !d.safe_for_user) return false;
    if (params.veg_type && d.veg_type !== params.veg_type) return false;
    if (params.jain_only && !(d.veg_type === "veg" && d.jain_friendly)) return false;
    if (typeof params.max_price === "number" && d.price > params.max_price) return false;
    if (typeof params.min_spice === "number" && d.spice_level < params.min_spice) return false;
    if (typeof params.max_spice === "number" && d.spice_level > params.max_spice) return false;
    if (typeof params.max_eta === "number" && (d.eta_minutes ?? 999) > params.max_eta) return false;
    if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
    return true;
  });

  // Sort safe dishes first, then rating desc, then price asc
  filtered.sort((a, b) => {
    if (Boolean(a.safe_for_user) !== Boolean(b.safe_for_user)) {
      return a.safe_for_user ? -1 : 1;
    }
    if (Math.abs(b.rating - a.rating) > 0.2) return b.rating - a.rating;
    return a.price - b.price;
  });

  return {
    restaurant: sanitized,
    dishes: filtered,
    total_dishes: allDishes.length,
    safe_dishes_count: enriched.filter((d) => d.safe_for_user).length,
    user_diet: user.diet,
    user_allergens: user.allergens,
    note: rest.is_open ? undefined : `${rest.name} is currently CLOSED and cannot accept orders.`,
  };
}

export function findSafeAlternativesForUser(
  user: User,
  restaurantId: string | null,
  options: { maxPrice?: number; maxSpice?: number; query?: string; limit?: number } = {}
): (Dish & { restaurant_name: string; eta_minutes: number })[] {
  const blocked = normalizeAllergens(user.allergens);
  const candidates: (Dish & { restaurant_name: string; eta_minutes: number })[] = [];

  const pool = restaurantId
    ? getAllRestaurants().filter((r) => r.id === restaurantId && r.is_open)
    : getAllRestaurants().filter((r) => r.city.toLowerCase() === user.city.toLowerCase() && r.is_open);

  const qLower = options.query?.trim().toLowerCase() ?? "";

  for (const r of pool) {
    for (const d of getDishesForRestaurant(r.id)) {
      if (!evaluateDishSafety(d, user.diet, blocked).safe) continue;
      if (typeof options.maxPrice === "number" && d.price > options.maxPrice) continue;
      if (typeof options.maxSpice === "number" && d.spice_level > options.maxSpice) continue;
      if (qLower && !d.name.toLowerCase().includes(qLower) && !r.cuisine.toLowerCase().includes(qLower)) continue;
      const { etaMinutes } = computeEtaMinutes(d.prep_minutes, user.lat, user.lng, r.lat, r.lng);
      candidates.push({ ...d, restaurant_name: r.name, eta_minutes: etaMinutes });
    }
  }

  candidates.sort((a, b) => b.rating - a.rating || a.price - b.price);
  return candidates.slice(0, options.limit ?? 5);
}

function computeCartHash(items: HydratedCartItem[]): string {
  const canonical = items
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .sort()
    .join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}

function calculateTotals(items: HydratedCartItem[]) {
  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  if (subtotal === 0) {
    return { subtotal: 0, deliveryFee: 0, taxes: 0, total: 0 };
  }
  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE_BASE;
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + taxes;
  return { subtotal, deliveryFee, taxes, total };
}

export async function getCartSummary(user: User): Promise<CartSummary> {
  const rawItems = await getCartItems(user.id);
  const hydrated: HydratedCartItem[] = [];
  let restId: string | null = null;
  let restName: string | null = null;
  let restOpen: boolean | null = null;
  let maxPrep = 0;

  for (const ci of rawItems) {
    const dish = getDishById(ci.dishId);
    const rest = getRestaurantById(ci.restaurantId);
    if (!dish || !rest) continue;
    restId = rest.id;
    restName = rest.name;
    restOpen = rest.is_open;
    maxPrep = Math.max(maxPrep, dish.prep_minutes);
    hydrated.push({
      dish_id: dish.id,
      dish_name: dish.name,
      restaurant_id: rest.id,
      restaurant_name: rest.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      unit_price: dish.price,
      prep_minutes: dish.prep_minutes,
      quantity: ci.quantity,
      line_total: dish.price * ci.quantity,
    });
  }

  const { subtotal, deliveryFee, taxes, total } = calculateTotals(hydrated);
  let etaMinutes = 0;
  if (restId) {
    const rest = getRestaurantById(restId);
    if (rest) {
      etaMinutes = computeEtaMinutes(maxPrep || 18, user.lat, user.lng, rest.lat, rest.lng).etaMinutes;
    }
  }

  return {
    user_id: user.id,
    restaurant_id: restId,
    restaurant_name: restName,
    restaurant_is_open: restOpen,
    items: hydrated,
    item_count: hydrated.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    delivery_fee: deliveryFee,
    taxes,
    total,
    eta_minutes: etaMinutes,
    exceeds_budget: total > user.budget,
    requires_high_value_confirmation: requiresHighValueConfirmation(total),
  };
}

export async function addDishToCart(
  user: User,
  dishId: string,
  quantity = 1,
  options: { replaceCartIfDifferentRestaurant?: boolean } = {}
): Promise<CartSummary> {
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
    throw new GuardrailError("INVALID_STATE", "Quantity must be an integer between 1 and 50.");
  }

  const dish = getDishById(dishId);
  if (!dish) {
    throw new GuardrailError("NOT_FOUND", `Dish ${dishId} not found.`);
  }
  const rest = getRestaurantById(dish.restaurant_id);
  if (!rest) {
    throw new GuardrailError("NOT_FOUND", `Restaurant ${dish.restaurant_id} not found.`);
  }

  // Guardrail 1: Closed restaurant check
  assertRestaurantOpen(rest);

  // Guardrail 2: Diet & Allergen safety check (in code, never bypassed by prompts!)
  const alternatives = findSafeAlternativesForUser(user, rest.id, { limit: 4 }).map((a) => ({
    id: a.id,
    name: a.name,
    price: a.price,
    spice_level: a.spice_level,
    veg_type: a.veg_type,
  }));
  assertDishSafeForUser(dish, user.diet, user.allergens, alternatives);

  // Guardrail 3: Single-restaurant cart enforcement
  const current = await getCartItems(user.id);
  if (current.length > 0 && current[0].restaurantId !== rest.id) {
    if (options.replaceCartIfDifferentRestaurant) {
      await clearCart(user.id);
    } else {
      const existingRest = getRestaurantById(current[0].restaurantId);
      throw new GuardrailError(
        "RESTAURANT_MISMATCH",
        `Your cart already has items from ${existingRest?.name ?? current[0].restaurantId}. Clear the cart or confirm replacing it before ordering from ${rest.name}.`,
        {
          current_restaurant_id: current[0].restaurantId,
          current_restaurant_name: existingRest?.name,
          requested_restaurant_id: rest.id,
          requested_restaurant_name: rest.name,
        }
      );
    }
  }

  await upsertCartItem(user.id, dish.id, rest.id, Math.floor(quantity), "add");
  return getCartSummary(user);
}

export async function updateCartItemQuantity(
  user: User,
  dishId: string,
  quantity: number
): Promise<CartSummary> {
  if (quantity <= 0) {
    await removeCartItem(user.id, dishId);
    return getCartSummary(user);
  }
  const dish = getDishById(dishId);
  if (!dish) {
    throw new GuardrailError("NOT_FOUND", `Dish ${dishId} not found.`);
  }
  const rest = getRestaurantById(dish.restaurant_id);
  if (rest) assertRestaurantOpen(rest);
  assertDishSafeForUser(dish, user.diet, user.allergens);
  await upsertCartItem(user.id, dish.id, dish.restaurant_id, Math.min(Math.floor(quantity), 50), "set");
  return getCartSummary(user);
}

export async function swapCartItem(
  user: User,
  removeDishId: string,
  addDishId: string
): Promise<CartSummary> {
  const current = await getCartItems(user.id);
  const existing = current.find((i) => i.dishId === removeDishId.toUpperCase());
  const qty = existing?.quantity ?? 1;

  const newDish = getDishById(addDishId);
  if (!newDish) {
    throw new GuardrailError("NOT_FOUND", `Replacement dish ${addDishId} not found.`);
  }
  const newRest = getRestaurantById(newDish.restaurant_id);
  if (!newRest) {
    throw new GuardrailError("NOT_FOUND", `Restaurant ${newDish.restaurant_id} not found.`);
  }
  assertRestaurantOpen(newRest);
  assertDishSafeForUser(newDish, user.diet, user.allergens);

  await removeCartItem(user.id, removeDishId.toUpperCase());
  await addDishToCart(user, newDish.id, qty, { replaceCartIfDifferentRestaurant: current.length <= 1 });
  return getCartSummary(user);
}

export async function previewOrderForUser(user: User) {
  const cart = await getCartSummary(user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new GuardrailError("EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.");
  }

  const rest = getRestaurantById(cart.restaurant_id);
  if (!rest) {
    throw new GuardrailError("NOT_FOUND", `Restaurant ${cart.restaurant_id} not found.`);
  }
  assertRestaurantOpen(rest);

  // Re-verify EVERY item against current user profile (diet & allergens)
  for (const item of cart.items) {
    const dish = getDishById(item.dish_id);
    if (!dish) continue;
    assertDishSafeForUser(dish, user.diet, user.allergens);
  }

  const cartHash = computeCartHash(cart.items);
  const confirmationId = `conf_${crypto.randomBytes(10).toString("hex")}`;
  const now = Date.now();
  const expiresAt = new Date(now + CONFIRMATION_TTL_MS).toISOString();
  const requiresHighValue = requiresHighValueConfirmation(cart.total);

  await saveConfirmation({
    id: confirmationId,
    userId: user.id,
    cartHash,
    restaurantId: rest.id,
    total: cart.total,
    requiresHighValueConfirmation: requiresHighValue,
    itemsSnapshot: cart.items,
    expiresAt,
    usedAt: null,
    createdAt: new Date(now).toISOString(),
  });

  const warnings: string[] = [];
  if (cart.exceeds_budget) {
    warnings.push(`Order total (₹${cart.total}) exceeds your saved budget (₹${user.budget}).`);
  }
  if (requiresHighValue) {
    warnings.push(
      `High-value order (> ₹2,000): explicit second confirmation is required before placing this order.`
    );
  }

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    expires_in_seconds: Math.round(CONFIRMATION_TTL_MS / 1000),
    restaurant_id: rest.id,
    restaurant_name: rest.name,
    delivery_address: user.address, // ALWAYS from authenticated server-side profile!
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    taxes: cart.taxes,
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    exceeds_budget: cart.exceeds_budget,
    requires_high_value_confirmation: requiresHighValue,
    safety_checks: {
      diet_verified: user.diet,
      allergens_checked: user.allergens,
      restaurant_open: true,
      all_items_safe: true,
    },
    warnings,
    next_step: requiresHighValue
      ? `Ask the user to explicitly confirm this high-value order of ₹${cart.total} (above ₹2,000), then call place_order with confirmation_id "${confirmationId}" and high_value_confirmed: true.`
      : `Show this summary to the user and wait for explicit confirmation ("yes"), then call place_order with confirmation_id "${confirmationId}".`,
  };
}

export async function placeOrderForUser(
  user: User,
  confirmationId: string | undefined | null,
  options: { highValueConfirmed?: boolean } = {}
): Promise<OrderView> {
  if (!confirmationId || typeof confirmationId !== "string" || !confirmationId.trim()) {
    throw new GuardrailError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required before placing an order."
    );
  }

  const conf = await getConfirmationById(confirmationId.trim());
  if (!conf || conf.userId !== user.id) {
    throw new GuardrailError(
      "CONFIRMATION_INVALID",
      "Invalid confirmation_id. Please run preview_order to generate a fresh confirmation for your cart."
    );
  }

  if (conf.usedAt) {
    throw new GuardrailError(
      "CONFIRMATION_USED",
      "This confirmation_id has already been used. Run preview_order again to place a new order."
    );
  }

  if (new Date(conf.expiresAt).getTime() < Date.now()) {
    throw new GuardrailError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired (10 minute limit). Please call preview_order again."
    );
  }

  const cart = await getCartSummary(user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new GuardrailError("EMPTY_CART", "Cannot place order: your cart is empty.");
  }

  const rest = getRestaurantById(cart.restaurant_id);
  if (!rest) {
    throw new GuardrailError("NOT_FOUND", `Restaurant ${cart.restaurant_id} not found.`);
  }
  assertRestaurantOpen(rest);

  // Re-check cart snapshot matches confirmation hash (prevents bait-and-switch mutations!)
  const currentHash = computeCartHash(cart.items);
  if (currentHash !== conf.cartHash) {
    throw new GuardrailError(
      "CART_MISMATCH",
      "Your cart changed after preview_order. Please call preview_order again to confirm the updated order."
    );
  }

  // Re-verify safety guardrails at commit time
  for (const item of cart.items) {
    const dish = getDishById(item.dish_id);
    if (dish) assertDishSafeForUser(dish, user.diet, user.allergens);
  }

  // Enforce > ₹2,000 double confirmation strictly in code
  if (requiresHighValueConfirmation(cart.total) && !options.highValueConfirmed) {
    throw new GuardrailError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Orders above ₹2,000 require explicit second confirmation (total is ₹${cart.total}). Re-confirm with the user and pass high_value_confirmed: true.`,
      { total: cart.total, threshold: 2000 }
    );
  }

  const orderId = `TWG-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const order: OrderRecord = {
    id: orderId,
    userId: user.id,
    restaurantId: rest.id,
    restaurantName: rest.name,
    items: cart.items,
    subtotal: cart.subtotal,
    deliveryFee: cart.delivery_fee,
    taxes: cart.taxes,
    total: cart.total,
    deliveryAddress: user.address, // Never overridden by external/restaurant text
    etaMinutes: cart.eta_minutes,
    status: "PLACED",
    confirmationId: conf.id,
    statusOverrideIndex: null,
    placedAt: now,
    updatedAt: now,
    cancelledAt: null,
  };

  await markConfirmationUsed(conf.id);
  await saveOrder(order);
  await clearCart(user.id);

  return toOrderView(order);
}

/**
 * Computes current simulated order status deterministically from elapsed time
 * (so it works across serverless invocations without background workers!)
 * OR from manual step override.
 */
export function computeSimulatedStatus(order: OrderRecord): {
  status: OrderStatus;
  stepIndex: number;
  secondsSincePlaced: number;
} {
  const secondsSincePlaced = Math.max(
    0,
    Math.floor((Date.now() - new Date(order.placedAt).getTime()) / 1000)
  );
  if (order.status === "CANCELLED") {
    return { status: "CANCELLED", stepIndex: -1, secondsSincePlaced };
  }

  let timeIndex = 0;
  if (secondsSincePlaced >= 110) timeIndex = 4; // DELIVERED
  else if (secondsSincePlaced >= 70) timeIndex = 3; // OUT_FOR_DELIVERY
  else if (secondsSincePlaced >= 35) timeIndex = 2; // PREPARING
  else if (secondsSincePlaced >= 12) timeIndex = 1; // ACCEPTED

  const stepIndex = Math.min(
    ORDER_LIFECYCLE.length - 1,
    Math.max(timeIndex, order.statusOverrideIndex ?? 0)
  );

  return {
    status: ORDER_LIFECYCLE[stepIndex],
    stepIndex,
    secondsSincePlaced,
  };
}

export function toOrderView(order: OrderRecord): OrderView {
  const { status, stepIndex, secondsSincePlaced } = computeSimulatedStatus(order);
  return {
    order_id: order.id,
    user_id: order.userId,
    restaurant_id: order.restaurantId,
    restaurant_name: order.restaurantName,
    items: order.items,
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    taxes: order.taxes,
    total: order.total,
    delivery_address: order.deliveryAddress,
    eta_minutes: order.etaMinutes,
    status,
    step_index: stepIndex,
    timeline: ORDER_LIFECYCLE.map((s, idx) => ({
      status: s,
      reached: status !== "CANCELLED" && idx <= stepIndex,
      active: status !== "CANCELLED" && idx === stepIndex,
    })),
    can_cancel: status === "PLACED" || status === "ACCEPTED" || status === "PREPARING",
    placed_at: order.placedAt,
    updated_at: order.updatedAt,
    cancelled_at: order.cancelledAt,
    seconds_since_placed: secondsSincePlaced,
  };
}

export async function trackOrderForUser(user: User, orderId: string): Promise<OrderView> {
  const order = await getOrderById(orderId.trim().toUpperCase());
  if (!order || order.userId !== user.id) {
    throw new GuardrailError("NOT_FOUND", `Order ${orderId} not found for your account.`);
  }
  return toOrderView(order);
}

export async function advanceOrderForUser(user: User, orderId: string): Promise<OrderView> {
  const order = await getOrderById(orderId.trim().toUpperCase());
  if (!order || order.userId !== user.id) {
    throw new GuardrailError("NOT_FOUND", `Order ${orderId} not found for your account.`);
  }
  const { status, stepIndex } = computeSimulatedStatus(order);
  if (status === "CANCELLED") {
    throw new GuardrailError("INVALID_STATE", "Cancelled orders cannot advance.");
  }
  const nextIndex = Math.min(ORDER_LIFECYCLE.length - 1, stepIndex + 1);
  const nextStatus = ORDER_LIFECYCLE[nextIndex];
  const updated = await updateOrderRecord(order.id, {
    status: nextStatus,
    statusOverrideIndex: nextIndex,
  });
  return toOrderView(updated ?? order);
}

export async function cancelOrderForUser(user: User, orderId: string): Promise<OrderView> {
  const order = await getOrderById(orderId.trim().toUpperCase());
  if (!order || order.userId !== user.id) {
    throw new GuardrailError("NOT_FOUND", `Order ${orderId} not found for your account.`);
  }
  const { status } = computeSimulatedStatus(order);
  if (status === "CANCELLED") {
    return toOrderView(order);
  }
  if (status === "OUT_FOR_DELIVERY" || status === "DELIVERED") {
    throw new GuardrailError(
      "INVALID_STATE",
      `Order ${order.id} cannot be cancelled because it is already ${status}.`
    );
  }
  const updated = await updateOrderRecord(order.id, {
    status: "CANCELLED",
    cancelledAt: new Date().toISOString(),
  });
  return toOrderView(updated ?? order);
}

export async function getOrderHistoryForUser(user: User): Promise<OrderView[]> {
  const orders = await listOrdersForUser(user.id);
  return orders.map(toOrderView);
}

export async function getUserUsualSuggestion(user: User): Promise<{
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price: number;
  times_ordered: number;
} | null> {
  const orders = await listOrdersForUser(user.id);
  if (orders.length === 0) return null;

  const counts = new Map<string, { count: number; dishId: string; restId: string; restName: string; dishName: string; price: number }>();
  for (const order of orders) {
    if (order.status === "CANCELLED") continue;
    for (const item of order.items) {
      const rest = getRestaurantById(item.restaurant_id);
      const dish = getDishById(item.dish_id);
      if (!rest?.is_open || !dish) continue;
      if (!evaluateDishSafety(dish, user.diet, user.allergens).safe) continue;
      const existing = counts.get(dish.id);
      if (existing) existing.count += item.quantity;
      else {
        counts.set(dish.id, {
          count: item.quantity,
          dishId: dish.id,
          restId: rest.id,
          restName: rest.name,
          dishName: dish.name,
          price: dish.price,
        });
      }
    }
  }

  let best: { count: number; dishId: string; restId: string; restName: string; dishName: string; price: number } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  if (!best) return null;
  return {
    restaurant_id: best.restId,
    restaurant_name: best.restName,
    dish_id: best.dishId,
    dish_name: best.dishName,
    price: best.price,
    times_ordered: best.count,
  };
}
