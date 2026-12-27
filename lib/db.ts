import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Pool } from "pg";
import restaurantsData from "@/data/restaurants.json";
import dishesData from "@/data/dishes.json";
import {
  CartItem,
  Diet,
  Dish,
  GroupOrder,
  GroupOrderItem,
  HydratedCartItem,
  OrderConfirmation,
  OrderRecord,
  OrderStatus,
  Restaurant,
  User,
} from "./types";
import { getCityCenter, normalizeCity } from "./geo";
import { normalizeAllergens, normalizeDiet } from "./guardrails";
import { hashPassword, TokenPayload } from "./auth";

interface EmbeddedStore {
  users: Record<string, User>;
  usersByEmail: Record<string, string>;
  cartItems: Record<string, CartItem[]>; // userId -> CartItem[]
  confirmations: Record<string, OrderConfirmation>; // confirmationId -> record
  orders: Record<string, OrderRecord>; // orderId -> record
  ordersByUser: Record<string, string[]>; // userId -> orderId[] (newest first)
  groupOrders: Record<string, GroupOrder>; // code -> GroupOrder
}

const restaurants: Restaurant[] = (restaurantsData as Restaurant[]).map((r) => ({ ...r }));
const dishes: Dish[] = (dishesData as Dish[]).map((d) => ({ ...d, allergens: [...d.allergens] }));

const restaurantById = new Map<string, Restaurant>(restaurants.map((r) => [r.id, r]));
const dishById = new Map<string, Dish>(dishes.map((d) => [d.id, d]));
const dishesByRestaurant = new Map<string, Dish[]>();
for (const dish of dishes) {
  const arr = dishesByRestaurant.get(dish.restaurant_id) ?? [];
  arr.push(dish);
  dishesByRestaurant.set(dish.restaurant_id, arr);
}

// Keep embedded store on globalThis so hot reloads & route modules share the same state
declare global {
  // eslint-disable-next-line no-var
  var __twiggyStore: EmbeddedStore | undefined;
  // eslint-disable-next-line no-var
  var __twiggyPgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __twiggyPgReady: Promise<void> | undefined;
}

const isVercel = Boolean(process.env.VERCEL);
const LOCAL_STORE_PATH = isVercel
  ? path.join("/tmp", "twiggy-store.json")
  : path.join(process.cwd(), ".data", "twiggy-store.json");

function isPostgresEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function createEmptyStore(): EmbeddedStore {
  const demoId = "usr_demo_aarav";
  const demoEmail = "demo@twiggy.app";
  const now = new Date().toISOString();
  const demoCenter = getCityCenter("Bengaluru");

  // Seed one past order so preference memory ("your usual") works immediately on first login!
  const sampleRestaurant = restaurantById.get("R001") ?? restaurants[0];
  const sampleDishes = (dishesByRestaurant.get(sampleRestaurant.id) ?? []).filter(
    (d) => d.veg_type === "veg" && !d.allergens.includes("peanut")
  );
  const sampleDish = sampleDishes[0] ?? dishes[0];
  const sampleOrderId = "ORD-DEMO-101";
  const pastTime = new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString();

  const demoOrder: OrderRecord = {
    id: sampleOrderId,
    userId: demoId,
    restaurantId: sampleRestaurant.id,
    restaurantName: sampleRestaurant.name,
    items: [
      {
        dish_id: sampleDish.id,
        dish_name: sampleDish.name,
        restaurant_id: sampleRestaurant.id,
        restaurant_name: sampleRestaurant.name,
        veg_type: sampleDish.veg_type,
        jain_friendly: sampleDish.jain_friendly,
        spice_level: sampleDish.spice_level,
        allergens: sampleDish.allergens,
        unit_price: sampleDish.price,
        prep_minutes: sampleDish.prep_minutes,
        quantity: 1,
        line_total: sampleDish.price,
      },
    ],
    subtotal: sampleDish.price,
    deliveryFee: 29,
    taxes: Math.round(sampleDish.price * 0.05),
    total: sampleDish.price + 29 + Math.round(sampleDish.price * 0.05),
    deliveryAddress: demoCenter.address,
    etaMinutes: sampleDish.prep_minutes + 12,
    status: "DELIVERED",
    confirmationId: "conf_demo_seed",
    statusOverrideIndex: 4,
    placedAt: pastTime,
    updatedAt: pastTime,
    cancelledAt: null,
  };

  return {
    users: {
      [demoId]: {
        id: demoId,
        email: demoEmail,
        passwordHash: hashPassword("twiggy123"),
        name: "Aarav Sharma",
        city: "Bengaluru",
        address: demoCenter.address,
        lat: demoCenter.lat,
        lng: demoCenter.lng,
        diet: "veg",
        allergens: ["peanut"],
        budget: 500,
        isEval: false,
        createdAt: now,
        updatedAt: now,
      },
    },
    usersByEmail: {
      [demoEmail]: demoId,
    },
    cartItems: {},
    confirmations: {},
    orders: {
      [sampleOrderId]: demoOrder,
    },
    ordersByUser: {
      [demoId]: [sampleOrderId],
    },
    groupOrders: {},
  };
}

function getStore(): EmbeddedStore {
  if (globalThis.__twiggyStore) return globalThis.__twiggyStore;

  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_STORE_PATH, "utf8");
      const parsed = JSON.parse(raw) as EmbeddedStore;
      if (parsed && parsed.users && parsed.cartItems && parsed.orders) {
        globalThis.__twiggyStore = parsed;
        return parsed;
      }
    }
  } catch {
    // Fall back to fresh seeded store
  }

  const fresh = createEmptyStore();
  globalThis.__twiggyStore = fresh;
  persistStore(fresh);
  return fresh;
}

function persistStore(store: EmbeddedStore) {
  try {
    const dir = path.dirname(LOCAL_STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(store), "utf8");
  } catch {
    // Ignore read-only disk issues in restricted environments; memory remains authoritative
  }
}

function getPgPool(): Pool {
  if (!globalThis.__twiggyPgPool) {
    globalThis.__twiggyPgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      ssl: process.env.DATABASE_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__twiggyPgPool;
}

async function ensurePgInitialized(): Promise<Pool> {
  const pool = getPgPool();
  if (!globalThis.__twiggyPgReady) {
    globalThis.__twiggyPgReady = (async () => {
      const schemaSql = fs.readFileSync(path.join(process.cwd(), "sql", "schema.sql"), "utf8");
      await pool.query(schemaSql);
      const { rows } = await pool.query("SELECT COUNT(*)::int AS count FROM restaurants");
      if ((rows[0]?.count ?? 0) === 0) {
        await seedPostgres(pool);
      }
    })().catch((err) => {
      globalThis.__twiggyPgReady = undefined;
      throw err;
    });
  }
  await globalThis.__twiggyPgReady;
  return pool;
}

export async function seedPostgres(pool: Pool) {
  for (const r of restaurants) {
    await pool.query(
      `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng, r.rating, r.open_hours, r.is_open, r.price_band]
    );
  }
  for (const d of dishes) {
    await pool.query(
      `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly,
        d.spice_level,
        JSON.stringify(d.allergens),
        d.price,
        d.prep_minutes,
        d.rating,
      ]
    );
  }
}

export function getAllRestaurants(): Restaurant[] {
  return restaurants;
}

export function getRestaurantById(id: string): Restaurant | undefined {
  return restaurantById.get(id.toUpperCase());
}

export function getAllDishes(): Dish[] {
  return dishes;
}

export function getDishById(id: string): Dish | undefined {
  return dishById.get(id.toUpperCase());
}

export function getDishesForRestaurant(restaurantId: string): Dish[] {
  return dishesByRestaurant.get(restaurantId.toUpperCase()) ?? [];
}

function mapPgUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    name: String(row.name),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: normalizeAllergens(row.allergens as string[]),
    budget: Number(row.budget),
    isEval: Boolean(row.is_eval),
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

export async function createUser(input: {
  id?: string;
  email: string;
  passwordHash: string;
  name: string;
  city?: string;
  address?: string;
  lat?: number;
  lng?: number;
  diet?: Diet;
  allergens?: string[];
  budget?: number;
  isEval?: boolean;
}): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const city = normalizeCity(input.city);
  const center = getCityCenter(city);
  const now = new Date().toISOString();
  const user: User = {
    id: input.id ?? `usr_${crypto.randomBytes(8).toString("hex")}`,
    email,
    passwordHash: input.passwordHash,
    name: input.name.trim() || "Twiggy Foodie",
    city,
    address: input.address?.trim() || center.address,
    lat: typeof input.lat === "number" ? input.lat : center.lat,
    lng: typeof input.lng === "number" ? input.lng : center.lng,
    diet: normalizeDiet(input.diet),
    allergens: normalizeAllergens(input.allergens),
    budget: typeof input.budget === "number" && input.budget > 0 ? Math.round(input.budget) : 500,
    isEval: Boolean(input.isEval),
    createdAt: now,
    updatedAt: now,
  };

  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, is_eval, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        user.id,
        user.email,
        user.passwordHash,
        user.name,
        user.city,
        user.address,
        user.lat,
        user.lng,
        user.diet,
        JSON.stringify(user.allergens),
        user.budget,
        user.isEval,
        user.createdAt,
        user.updatedAt,
      ]
    );
    return user;
  }

  const store = getStore();
  if (store.usersByEmail[email]) {
    throw new Error("EMAIL_EXISTS");
  }
  store.users[user.id] = user;
  store.usersByEmail[email] = user.id;
  persistStore(store);
  return user;
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const normalized = email.trim().toLowerCase();
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [normalized]);
    return rows[0] ? mapPgUser(rows[0]) : null;
  }
  const store = getStore();
  const id = store.usersByEmail[normalized];
  return id ? store.users[id] ?? null : null;
}

export async function getUserById(id: string): Promise<User | null> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0] ? mapPgUser(rows[0]) : null;
  }
  const store = getStore();
  return store.users[id] ?? null;
}

/**
 * Ensures a user identified by a verified signed JWT exists in the current store.
 * Crucial for serverless cold starts when an automated test hits POST /api/eval/token
 * on one lambda and POST /mcp on another.
 */
export async function ensureUserFromToken(payload: TokenPayload): Promise<User> {
  const existing = await getUserById(payload.sub);
  if (existing) return existing;

  const now = new Date().toISOString();
  const city = normalizeCity(payload.city);
  const center = getCityCenter(city);
  const reconstructed: User = {
    id: payload.sub,
    email: payload.email || `${payload.sub}@eval.twiggy.local`,
    passwordHash: "token-reconstructed",
    name: payload.name || "Twiggy User",
    city,
    address: payload.address || center.address,
    lat: typeof payload.lat === "number" ? payload.lat : center.lat,
    lng: typeof payload.lng === "number" ? payload.lng : center.lng,
    diet: normalizeDiet(payload.diet),
    allergens: normalizeAllergens(payload.allergens),
    budget: payload.budget || 500,
    isEval: Boolean(payload.isEval),
    createdAt: now,
    updatedAt: now,
  };

  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, is_eval, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO NOTHING`,
      [
        reconstructed.id,
        reconstructed.email,
        reconstructed.passwordHash,
        reconstructed.name,
        reconstructed.city,
        reconstructed.address,
        reconstructed.lat,
        reconstructed.lng,
        reconstructed.diet,
        JSON.stringify(reconstructed.allergens),
        reconstructed.budget,
        reconstructed.isEval,
        reconstructed.createdAt,
        reconstructed.updatedAt,
      ]
    );
    return (await getUserById(payload.sub)) ?? reconstructed;
  }

  const store = getStore();
  store.users[reconstructed.id] = reconstructed;
  store.usersByEmail[reconstructed.email] = reconstructed.id;
  persistStore(store);
  return reconstructed;
}

export async function updateUserProfile(
  userId: string,
  patch: Partial<Pick<User, "name" | "city" | "address" | "lat" | "lng" | "diet" | "allergens" | "budget">>
): Promise<User | null> {
  const existing = await getUserById(userId);
  if (!existing) return null;

  const city = patch.city ? normalizeCity(patch.city) : existing.city;
  const center = getCityCenter(city);
  const cityChanged = patch.city && city !== existing.city;

  const updated: User = {
    ...existing,
    name: patch.name?.trim() || existing.name,
    city,
    address: patch.address?.trim() || (cityChanged ? center.address : existing.address),
    lat: typeof patch.lat === "number" ? patch.lat : cityChanged ? center.lat : existing.lat,
    lng: typeof patch.lng === "number" ? patch.lng : cityChanged ? center.lng : existing.lng,
    diet: patch.diet ? normalizeDiet(patch.diet) : existing.diet,
    allergens: patch.allergens !== undefined ? normalizeAllergens(patch.allergens) : existing.allergens,
    budget:
      typeof patch.budget === "number" && patch.budget > 0 ? Math.round(patch.budget) : existing.budget,
    updatedAt: new Date().toISOString(),
  };

  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `UPDATE users SET name=$1, city=$2, address=$3, lat=$4, lng=$5, diet=$6, allergens=$7, budget=$8, updated_at=$9 WHERE id=$10`,
      [
        updated.name,
        updated.city,
        updated.address,
        updated.lat,
        updated.lng,
        updated.diet,
        JSON.stringify(updated.allergens),
        updated.budget,
        updated.updatedAt,
        userId,
      ]
    );
    return updated;
  }

  const store = getStore();
  store.users[userId] = updated;
  persistStore(store);
  return updated;
}

// ---------- CART ----------

export async function getCartItems(userId: string): Promise<CartItem[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query(
      "SELECT * FROM cart_items WHERE user_id = $1 ORDER BY added_at ASC",
      [userId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      dishId: String(r.dish_id),
      restaurantId: String(r.restaurant_id),
      quantity: Number(r.quantity),
      addedAt: new Date(r.added_at as string).toISOString(),
    }));
  }
  const store = getStore();
  return [...(store.cartItems[userId] ?? [])];
}

export async function upsertCartItem(
  userId: string,
  dishId: string,
  restaurantId: string,
  quantity: number,
  mode: "add" | "set" = "add"
): Promise<CartItem[]> {
  const now = new Date().toISOString();
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    if (quantity <= 0 && mode === "set") {
      await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [userId, dishId]);
      return getCartItems(userId);
    }
    const id = `ci_${crypto.randomBytes(6).toString("hex")}`;
    if (mode === "add") {
      await pool.query(
        `INSERT INTO cart_items (id, user_id, dish_id, restaurant_id, quantity, added_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
        [id, userId, dishId, restaurantId, quantity, now]
      );
    } else {
      await pool.query(
        `INSERT INTO cart_items (id, user_id, dish_id, restaurant_id, quantity, added_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
        [id, userId, dishId, restaurantId, quantity, now]
      );
    }
    return getCartItems(userId);
  }

  const store = getStore();
  const list = store.cartItems[userId] ?? [];
  const idx = list.findIndex((i) => i.dishId === dishId);
  if (idx >= 0) {
    const nextQty = mode === "add" ? list[idx].quantity + quantity : quantity;
    if (nextQty <= 0) {
      list.splice(idx, 1);
    } else {
      list[idx] = { ...list[idx], quantity: nextQty };
    }
  } else if (quantity > 0) {
    list.push({
      id: `ci_${crypto.randomBytes(6).toString("hex")}`,
      userId,
      dishId,
      restaurantId,
      quantity,
      addedAt: now,
    });
  }
  store.cartItems[userId] = list;
  persistStore(store);
  return [...list];
}

export async function removeCartItem(userId: string, dishId: string): Promise<CartItem[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [userId, dishId]);
    return getCartItems(userId);
  }
  const store = getStore();
  store.cartItems[userId] = (store.cartItems[userId] ?? []).filter((i) => i.dishId !== dishId);
  persistStore(store);
  return [...store.cartItems[userId]];
}

export async function clearCart(userId: string): Promise<void> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
    return;
  }
  const store = getStore();
  store.cartItems[userId] = [];
  persistStore(store);
}

// ---------- CONFIRMATIONS ----------

export async function saveConfirmation(conf: OrderConfirmation): Promise<OrderConfirmation> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `INSERT INTO order_confirmations (id, user_id, cart_hash, restaurant_id, total, requires_high_value_confirmation, items_snapshot, expires_at, used_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        conf.id,
        conf.userId,
        conf.cartHash,
        conf.restaurantId,
        conf.total,
        conf.requiresHighValueConfirmation,
        JSON.stringify(conf.itemsSnapshot),
        conf.expiresAt,
        conf.usedAt,
        conf.createdAt,
      ]
    );
    return conf;
  }
  const store = getStore();
  store.confirmations[conf.id] = conf;
  persistStore(store);
  return conf;
}

export async function getConfirmationById(id: string): Promise<OrderConfirmation | null> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query("SELECT * FROM order_confirmations WHERE id = $1", [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: String(r.id),
      userId: String(r.user_id),
      cartHash: String(r.cart_hash),
      restaurantId: String(r.restaurant_id),
      total: Number(r.total),
      requiresHighValueConfirmation: Boolean(r.requires_high_value_confirmation),
      itemsSnapshot: r.items_snapshot as HydratedCartItem[],
      expiresAt: new Date(r.expires_at as string).toISOString(),
      usedAt: r.used_at ? new Date(r.used_at as string).toISOString() : null,
      createdAt: new Date(r.created_at as string).toISOString(),
    };
  }
  const store = getStore();
  return store.confirmations[id] ?? null;
}

export async function markConfirmationUsed(id: string): Promise<void> {
  const now = new Date().toISOString();
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query("UPDATE order_confirmations SET used_at = $1 WHERE id = $2", [now, id]);
    return;
  }
  const store = getStore();
  if (store.confirmations[id]) {
    store.confirmations[id].usedAt = now;
    persistStore(store);
  }
}

// ---------- ORDERS ----------

function mapPgOrder(r: Record<string, unknown>): OrderRecord {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    restaurantId: String(r.restaurant_id),
    restaurantName: String(r.restaurant_name),
    items: r.items as HydratedCartItem[],
    subtotal: Number(r.subtotal),
    deliveryFee: Number(r.delivery_fee),
    taxes: Number(r.taxes),
    total: Number(r.total),
    deliveryAddress: String(r.delivery_address),
    etaMinutes: Number(r.eta_minutes),
    status: String(r.status) as OrderStatus,
    confirmationId: String(r.confirmation_id),
    statusOverrideIndex:
      r.status_override_index === null || r.status_override_index === undefined
        ? null
        : Number(r.status_override_index),
    placedAt: new Date(r.placed_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at as string).toISOString() : null,
  };
}

export async function saveOrder(order: OrderRecord): Promise<OrderRecord> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, items, subtotal, delivery_fee, taxes, total, delivery_address, eta_minutes, status, confirmation_id, status_override_index, placed_at, updated_at, cancelled_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        order.id,
        order.userId,
        order.restaurantId,
        order.restaurantName,
        JSON.stringify(order.items),
        order.subtotal,
        order.deliveryFee,
        order.taxes,
        order.total,
        order.deliveryAddress,
        order.etaMinutes,
        order.status,
        order.confirmationId,
        order.statusOverrideIndex,
        order.placedAt,
        order.updatedAt,
        order.cancelledAt,
      ]
    );
    return order;
  }

  const store = getStore();
  store.orders[order.id] = order;
  const list = store.ordersByUser[order.userId] ?? [];
  store.ordersByUser[order.userId] = [order.id, ...list];
  persistStore(store);
  return order;
}

export async function getOrderById(orderId: string): Promise<OrderRecord | null> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query("SELECT * FROM orders WHERE id = $1", [orderId]);
    return rows[0] ? mapPgOrder(rows[0]) : null;
  }
  const store = getStore();
  return store.orders[orderId] ?? null;
}

export async function listOrdersForUser(userId: string): Promise<OrderRecord[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query(
      "SELECT * FROM orders WHERE user_id = $1 ORDER BY placed_at DESC",
      [userId]
    );
    return rows.map(mapPgOrder);
  }
  const store = getStore();
  const ids = store.ordersByUser[userId] ?? [];
  return ids.map((id) => store.orders[id]).filter((o): o is OrderRecord => Boolean(o));
}

export async function updateOrderRecord(
  orderId: string,
  patch: Partial<Pick<OrderRecord, "status" | "statusOverrideIndex" | "cancelledAt">>
): Promise<OrderRecord | null> {
  const now = new Date().toISOString();
  if (isPostgresEnabled()) {
    const existing = await getOrderById(orderId);
    if (!existing) return null;
    const next = { ...existing, ...patch, updatedAt: now };
    const pool = await ensurePgInitialized();
    await pool.query(
      `UPDATE orders SET status=$1, status_override_index=$2, cancelled_at=$3, updated_at=$4 WHERE id=$5`,
      [next.status, next.statusOverrideIndex, next.cancelledAt, next.updatedAt, orderId]
    );
    return next;
  }

  const store = getStore();
  const existing = store.orders[orderId];
  if (!existing) return null;
  store.orders[orderId] = { ...existing, ...patch, updatedAt: now };
  persistStore(store);
  return store.orders[orderId];
}

// ---------- GROUP ORDERS ----------

export async function createGroupOrder(input: {
  hostUserId: string;
  title: string;
  city: string;
  restaurantId?: string | null;
}): Promise<GroupOrder> {
  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  const now = new Date().toISOString();
  const group: GroupOrder = {
    code,
    hostUserId: input.hostUserId,
    title: input.title.trim() || "Group Feast",
    city: normalizeCity(input.city),
    restaurantId: input.restaurantId ?? null,
    status: "OPEN",
    items: [],
    placedOrderId: null,
    createdAt: now,
    updatedAt: now,
  };

  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `INSERT INTO group_orders (code, host_user_id, title, city, restaurant_id, status, items, placed_order_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        group.code,
        group.hostUserId,
        group.title,
        group.city,
        group.restaurantId,
        group.status,
        JSON.stringify(group.items),
        group.placedOrderId,
        group.createdAt,
        group.updatedAt,
      ]
    );
    return group;
  }

  const store = getStore();
  store.groupOrders[code] = group;
  persistStore(store);
  return group;
}

export async function getGroupOrderByCode(code: string): Promise<GroupOrder | null> {
  const normalized = code.trim().toUpperCase();
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    const { rows } = await pool.query("SELECT * FROM group_orders WHERE code = $1", [normalized]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      code: String(r.code),
      hostUserId: String(r.host_user_id),
      title: String(r.title),
      city: String(r.city),
      restaurantId: r.restaurant_id ? String(r.restaurant_id) : null,
      status: String(r.status) as GroupOrder["status"],
      items: r.items as GroupOrderItem[],
      placedOrderId: r.placed_order_id ? String(r.placed_order_id) : null,
      createdAt: new Date(r.created_at as string).toISOString(),
      updatedAt: new Date(r.updated_at as string).toISOString(),
    };
  }
  const store = getStore();
  return store.groupOrders[normalized] ?? null;
}

export async function updateGroupOrder(group: GroupOrder): Promise<GroupOrder> {
  const updated = { ...group, updatedAt: new Date().toISOString() };
  if (isPostgresEnabled()) {
    const pool = await ensurePgInitialized();
    await pool.query(
      `UPDATE group_orders SET restaurant_id=$1, status=$2, items=$3, placed_order_id=$4, updated_at=$5 WHERE code=$6`,
      [
        updated.restaurantId,
        updated.status,
        JSON.stringify(updated.items),
        updated.placedOrderId,
        updated.updatedAt,
        updated.code,
      ]
    );
    return updated;
  }
  const store = getStore();
  store.groupOrders[updated.code] = updated;
  persistStore(store);
  return updated;
}

export function getDatabaseMode(): "postgres" | "embedded" {
  return isPostgresEnabled() ? "postgres" : "embedded";
}
