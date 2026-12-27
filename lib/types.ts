export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export type VegType = "veg" | "egg" | "nonveg";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE: Exclude<OrderStatus, "CANCELLED">[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const HIGH_VALUE_THRESHOLD = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DELIVERY_FEE_BASE = 29;
export const FREE_DELIVERY_THRESHOLD = 499;
export const TAX_RATE = 0.05; // 5% GST

export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const KNOWN_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  isEval: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<User, "passwordHash">;

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface SanitizedRestaurant extends Restaurant {
  raw_description_flagged: boolean;
  distance_km?: number;
  eta_minutes?: number;
  min_price?: number;
  max_price?: number;
  safe_dish_count?: number;
  veg_dish_count?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface DishWithSafety extends Dish {
  restaurant_name?: string;
  eta_minutes?: number;
  safe_for_user?: boolean;
  violation_reasons?: string[];
}

export interface CartItem {
  id: string;
  userId: string;
  dishId: string;
  restaurantId: string;
  quantity: number;
  addedAt: string;
}

export interface HydratedCartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  prep_minutes: number;
  quantity: number;
  line_total: number;
}

export interface CartSummary {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: HydratedCartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  exceeds_budget: boolean;
  requires_high_value_confirmation: boolean;
}

export interface OrderConfirmation {
  id: string;
  userId: string;
  cartHash: string;
  restaurantId: string;
  total: number;
  requiresHighValueConfirmation: boolean;
  itemsSnapshot: HydratedCartItem[];
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  items: HydratedCartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  deliveryAddress: string;
  etaMinutes: number;
  status: OrderStatus;
  confirmationId: string;
  statusOverrideIndex: number | null;
  placedAt: string;
  updatedAt: string;
  cancelledAt: string | null;
}

export interface OrderView {
  order_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: HydratedCartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  delivery_address: string;
  eta_minutes: number;
  status: OrderStatus;
  step_index: number;
  timeline: { status: Exclude<OrderStatus, "CANCELLED">; reached: boolean; active: boolean }[];
  can_cancel: boolean;
  placed_at: string;
  updated_at: string;
  cancelled_at: string | null;
  seconds_since_placed: number;
}

export interface GroupOrderItem {
  id: string;
  participant_name: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  unit_price: number;
  quantity: number;
  veg_type: VegType;
  allergens: string[];
  added_at: string;
}

export interface GroupOrder {
  code: string;
  hostUserId: string;
  title: string;
  city: string;
  restaurantId: string | null;
  status: "OPEN" | "ORDERED" | "CLOSED";
  items: GroupOrderItem[];
  placedOrderId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
  ok: boolean;
  duration_ms: number;
  error?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTraceEntry[];
  preview?: {
    confirmation_id: string;
    total: number;
    restaurant_name: string;
    expires_at: string;
    requires_high_value_confirmation: boolean;
  };
  orderId?: string;
  createdAt: string;
}
