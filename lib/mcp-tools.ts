import { z } from "zod";
import {
  addDishToCart,
  cancelOrderForUser,
  getCartSummary,
  getMenuForUser,
  getOrderHistoryForUser,
  getUserUsualSuggestion,
  placeOrderForUser,
  previewOrderForUser,
  searchRestaurantsForUser,
  swapCartItem,
  trackOrderForUser,
  updateCartItemQuantity,
} from "./commerce";
import { clearCart } from "./db";
import { GuardrailError } from "./guardrails";
import { User } from "./types";

export interface McpToolExecutionResult {
  ok: boolean;
  data: Record<string, unknown>;
  errorCode?: string;
}

export const searchRestaurantsInputSchema = z.object({
  city: z.string().optional().describe("City name (defaults to user's saved city)"),
  cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Biryani, Chinese, Desserts"),
  query: z.string().optional().describe("Keyword matching restaurant name, cuisine, or dish name"),
  veg_only: z.boolean().optional().describe("Filter to restaurants with vegetarian options"),
  jain_only: z.boolean().optional().describe("Filter to restaurants with Jain-friendly dishes"),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
  max_eta: z.number().positive().optional().describe("Maximum delivery ETA in minutes"),
  open_only: z.boolean().optional().describe("Only include currently open restaurants"),
  limit: z.number().int().min(1).max(50).optional().describe("Maximum number of restaurants to return"),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).describe("Restaurant ID such as R001"),
  query: z.string().optional().describe("Optional dish name search keyword"),
  veg_type: z.enum(["veg", "egg", "nonveg"]).optional().describe("Filter by dish veg_type"),
  jain_only: z.boolean().optional().describe("Only show Jain-friendly dishes"),
  max_price: z.number().positive().optional().describe("Maximum price per dish in INR"),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
  max_eta: z.number().positive().optional().describe("Maximum delivery ETA in minutes"),
  exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude"),
  safe_only: z.boolean().optional().describe("If true, hide dishes unsafe for the user's profile"),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().min(1).describe("Dish ID such as D0001"),
  quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add"),
  replace_cart_if_different_restaurant: z
    .boolean()
    .optional()
    .describe("Clear cart and switch restaurant if cart holds items from another restaurant"),
});

export const viewCartInputSchema = z.object({});

export const updateCartItemInputSchema = z.object({
  dish_id: z.string().min(1).describe("Existing dish ID in cart"),
  quantity: z.number().int().min(0).max(50).optional().describe("New quantity (0 removes item)"),
  swap_for_dish_id: z.string().optional().describe("If provided, swaps dish_id out for this dish ID"),
  clear_cart: z.boolean().optional().describe("If true, clears the entire cart"),
});

export const previewOrderInputSchema = z.object({});

export const placeOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .min(1)
    .describe("Valid, unexpired confirmation_id returned by preview_order"),
  high_value_confirmed: z
    .boolean()
    .optional()
    .describe("Must be true when order total exceeds ₹2,000 after explicit second user confirmation"),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().min(1).describe("Order ID such as TWG-A1B2C3"),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().min(1).describe("Order ID to cancel"),
});

export const getOrderHistoryInputSchema = z.object({});

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: z.ZodTypeAny;
  jsonSchema: Record<string, unknown>;
  execute: (user: User, args: Record<string, unknown>) => Promise<McpToolExecutionResult>;
}

function wrapGuardrail(err: unknown): McpToolExecutionResult {
  if (err instanceof GuardrailError) {
    return {
      ok: false,
      errorCode: err.code,
      data: {
        error: err.code,
        message: err.message,
        ...err.details,
      },
    };
  }
  const msg = err instanceof Error ? err.message : "Tool execution failed";
  return {
    ok: false,
    errorCode: "INTERNAL_ERROR",
    data: { error: "INTERNAL_ERROR", message: msg },
  };
}

export const TWIGGY_TOOLS: ToolDefinition[] = [
  {
    name: "search_restaurants",
    description:
      "Search Twiggy restaurants in a city with filters for cuisine, query, rating, price, ETA, diet (veg/jain), and open status. Restaurant descriptions are sanitized untrusted data.",
    inputSchema: searchRestaurantsInputSchema,
    jsonSchema: {
      type: "object",
      properties: {
        city: { type: "string", description: "City name (defaults to user's saved city)" },
        cuisine: { type: "string", description: "Cuisine filter" },
        query: { type: "string", description: "Search keyword for restaurant or dish" },
        veg_only: { type: "boolean" },
        jain_only: { type: "boolean" },
        min_rating: { type: "number" },
        max_price: { type: "number" },
        max_eta: { type: "number" },
        open_only: { type: "boolean" },
        limit: { type: "integer" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = searchRestaurantsInputSchema.parse(rawArgs);
        const result = searchRestaurantsForUser(user, args);
        return { ok: true, data: result as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "get_menu",
    description:
      "Get a restaurant's menu with delivery ETA, spice level, allergens, veg_type, jain_friendly status, and automatic safety annotations for the authenticated user's diet and allergen profile.",
    inputSchema: getMenuInputSchema,
    jsonSchema: {
      type: "object",
      required: ["restaurant_id"],
      properties: {
        restaurant_id: { type: "string", description: "Restaurant ID (e.g. R001)" },
        query: { type: "string" },
        veg_type: { type: "string", enum: ["veg", "egg", "nonveg"] },
        jain_only: { type: "boolean" },
        max_price: { type: "number" },
        min_spice: { type: "integer" },
        max_spice: { type: "integer" },
        max_eta: { type: "number" },
        exclude_allergens: { type: "array", items: { type: "string" } },
        safe_only: { type: "boolean" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = getMenuInputSchema.parse(rawArgs);
        const result = getMenuForUser(user, args);
        return { ok: true, data: result as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "add_to_cart",
    description:
      "Add a dish to the user's cart. Enforces server-side diet, allergen, and open-restaurant guardrails in code. Returns structured alternatives if blocked.",
    inputSchema: addToCartInputSchema,
    jsonSchema: {
      type: "object",
      required: ["dish_id"],
      properties: {
        dish_id: { type: "string", description: "Dish ID (e.g. D0001)" },
        quantity: { type: "integer", minimum: 1, maximum: 50, default: 1 },
        replace_cart_if_different_restaurant: { type: "boolean" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = addToCartInputSchema.parse(rawArgs);
        const cart = await addDishToCart(user, args.dish_id, args.quantity, {
          replaceCartIfDifferentRestaurant: args.replace_cart_if_different_restaurant,
        });
        return { ok: true, data: cart as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "view_cart",
    description: "View the authenticated user's current cart with itemized totals, delivery fee, taxes, ETA, and budget flags.",
    inputSchema: viewCartInputSchema,
    jsonSchema: {
      type: "object",
      properties: {},
    },
    async execute(user) {
      try {
        const cart = await getCartSummary(user);
        return { ok: true, data: cart as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "update_cart_item",
    description: "Change the quantity of a dish in the cart, remove it (quantity 0), swap it for another dish, or clear the cart. Still enforces diet/allergen guardrails.",
    inputSchema: updateCartItemInputSchema,
    jsonSchema: {
      type: "object",
      required: ["dish_id"],
      properties: {
        dish_id: { type: "string" },
        quantity: { type: "integer", minimum: 0, maximum: 50 },
        swap_for_dish_id: { type: "string" },
        clear_cart: { type: "boolean" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = updateCartItemInputSchema.parse(rawArgs);
        if (args.clear_cart) {
          await clearCart(user.id);
          const cart = await getCartSummary(user);
          return { ok: true, data: cart as unknown as Record<string, unknown> };
        }
        if (args.swap_for_dish_id) {
          const cart = await swapCartItem(user, args.dish_id, args.swap_for_dish_id);
          return { ok: true, data: cart as unknown as Record<string, unknown> };
        }
        const cart = await updateCartItemQuantity(user, args.dish_id, args.quantity ?? 1);
        return { ok: true, data: cart as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "preview_order",
    description:
      "Validate the user's cart, verify diet/allergens and restaurant status, and issue a short-lived confirmation_id required by place_order. Always show the preview to the user before placing an order.",
    inputSchema: previewOrderInputSchema,
    jsonSchema: {
      type: "object",
      properties: {},
    },
    async execute(user) {
      try {
        const preview = await previewOrderForUser(user);
        return { ok: true, data: preview as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "place_order",
    description:
      "Place the order using a valid, unexpired confirmation_id from preview_order. Never succeeds without confirmation_id. Orders over ₹2,000 require high_value_confirmed: true.",
    inputSchema: placeOrderInputSchema,
    jsonSchema: {
      type: "object",
      required: ["confirmation_id"],
      properties: {
        confirmation_id: { type: "string", description: "Confirmation ID returned by preview_order" },
        high_value_confirmed: {
          type: "boolean",
          description: "Required true when order total exceeds ₹2,000",
        },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = placeOrderInputSchema.parse(rawArgs);
        const order = await placeOrderForUser(user, args.confirmation_id, {
          highValueConfirmed: args.high_value_confirmed,
        });
        return { ok: true, data: order as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "track_order",
    description: "Track an order's live simulated lifecycle status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED).",
    inputSchema: trackOrderInputSchema,
    jsonSchema: {
      type: "object",
      required: ["order_id"],
      properties: {
        order_id: { type: "string", description: "Order ID such as TWG-A1B2C3" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = trackOrderInputSchema.parse(rawArgs);
        const order = await trackOrderForUser(user, args.order_id);
        return { ok: true, data: order as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "cancel_order",
    description: "Cancel an order that belongs to the authenticated user (allowed while PLACED, ACCEPTED, or PREPARING).",
    inputSchema: cancelOrderInputSchema,
    jsonSchema: {
      type: "object",
      required: ["order_id"],
      properties: {
        order_id: { type: "string", description: "Order ID to cancel" },
      },
    },
    async execute(user, rawArgs) {
      try {
        const args = cancelOrderInputSchema.parse(rawArgs);
        const order = await cancelOrderForUser(user, args.order_id);
        return { ok: true, data: order as unknown as Record<string, unknown> };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
  {
    name: "get_order_history",
    description: "Retrieve the user's past orders and their most frequently ordered safe dish ('your usual') for preference memory.",
    inputSchema: getOrderHistoryInputSchema,
    jsonSchema: {
      type: "object",
      properties: {},
    },
    async execute(user) {
      try {
        const orders = await getOrderHistoryForUser(user);
        const usual = await getUserUsualSuggestion(user);
        return {
          ok: true,
          data: {
            orders: orders.slice(0, 10),
            total_orders: orders.length,
            usual_suggestion: usual,
          },
        };
      } catch (err) {
        return wrapGuardrail(err);
      }
    },
  },
];

export const TOOL_BY_NAME = new Map<string, ToolDefinition>(TWIGGY_TOOLS.map((t) => [t.name, t]));

export async function executeTwiggyTool(
  user: User,
  name: string,
  args: Record<string, unknown>
): Promise<McpToolExecutionResult> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) {
    return {
      ok: false,
      errorCode: "UNKNOWN_TOOL",
      data: { error: "UNKNOWN_TOOL", message: `Unknown tool: ${name}` },
    };
  }
  return tool.execute(user, args);
}
