import {
  Diet,
  Dish,
  HIGH_VALUE_THRESHOLD,
  Restaurant,
  SanitizedRestaurant,
  VegType,
} from "./types";

export class GuardrailError extends Error {
  public readonly code:
    | "DIET_VIOLATION"
    | "ALLERGEN_VIOLATION"
    | "RESTAURANT_CLOSED"
    | "RESTAURANT_MISMATCH"
    | "CONFIRMATION_REQUIRED"
    | "CONFIRMATION_INVALID"
    | "CONFIRMATION_EXPIRED"
    | "CONFIRMATION_USED"
    | "CART_MISMATCH"
    | "HIGH_VALUE_CONFIRMATION_REQUIRED"
    | "EMPTY_CART"
    | "NOT_FOUND"
    | "INVALID_STATE";
  public readonly details: Record<string, unknown>;

  constructor(
    code: GuardrailError["code"],
    message: string,
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.details = details;
  }
}

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/-/g, "_");
  if (ALLERGEN_SYNONYMS[key]) return ALLERGEN_SYNONYMS[key];
  const spaced = key.replace(/_/g, " ");
  if (ALLERGEN_SYNONYMS[spaced]) return ALLERGEN_SYNONYMS[spaced];
  return key;
}

export function normalizeAllergens(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((item) => (typeof item === "string" ? normalizeAllergen(item) : ""))
        .filter(Boolean)
    )
  );
}

export function normalizeDiet(raw?: string | null): Diet {
  if (!raw) return "veg";
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (cleaned === "jain") return "jain";
  if (cleaned === "eggetarian" || cleaned === "egg" || cleaned === "eggitarian") return "eggetarian";
  if (cleaned === "nonveg" || cleaned === "nonvegetarian" || cleaned === "all") return "nonveg";
  return "veg";
}

/**
 * Diet compatibility matrix:
 * - jain: veg only AND jain_friendly === true
 * - veg: veg only
 * - eggetarian: veg or egg
 * - nonveg: veg, egg, or nonveg
 */
export function isDishAllowedForDiet(dish: Pick<Dish, "veg_type" | "jain_friendly">, diet: Diet): boolean {
  const vt: VegType = dish.veg_type;
  switch (diet) {
    case "jain":
      return vt === "veg" && dish.jain_friendly === true;
    case "veg":
      return vt === "veg";
    case "eggetarian":
      return vt === "veg" || vt === "egg";
    case "nonveg":
      return true;
  }
}

/**
 * Checks whether a dish contains any of the user's blocked allergens.
 * Uses the canonical dish.allergens array plus strict keyword checks for egg/shellfish/peanut
 * in dish names so mislabeled items are still caught.
 */
export function getConflictingAllergens(
  dish: Pick<Dish, "name" | "veg_type" | "allergens">,
  userAllergens: string[]
): string[] {
  const blocked = new Set(normalizeAllergens(userAllergens));
  if (blocked.size === 0) return [];

  const conflicts = new Set<string>();
  for (const a of normalizeAllergens(dish.allergens)) {
    if (blocked.has(a)) conflicts.add(a);
  }

  // Secondary safety net: egg veg_type implies egg allergen even if omitted
  if (blocked.has("egg") && dish.veg_type === "egg") {
    conflicts.add("egg");
  }

  // Secondary keyword safety net on dish names for high-risk allergens
  const nameLower = dish.name.toLowerCase();
  if (blocked.has("shellfish") && /\b(prawn|prawns|shrimp|crab|lobster|squid|mussel|clam)\b/.test(nameLower)) {
    conflicts.add("shellfish");
  }
  if (blocked.has("peanut") && /\b(peanut|peanuts|groundnut|satay)\b/.test(nameLower)) {
    conflicts.add("peanut");
  }
  if (blocked.has("egg") && /\b(egg|eggs|omelette|omelet|anda|eggless)\b/.test(nameLower) && !nameLower.includes("eggless")) {
    conflicts.add("egg");
  }

  return Array.from(conflicts);
}

export interface DishSafetyResult {
  safe: boolean;
  reasons: string[];
  dietOk: boolean;
  conflictingAllergens: string[];
}

export function evaluateDishSafety(
  dish: Pick<Dish, "name" | "veg_type" | "jain_friendly" | "allergens">,
  diet: Diet,
  userAllergens: string[]
): DishSafetyResult {
  const reasons: string[] = [];
  const dietOk = isDishAllowedForDiet(dish, diet);
  if (!dietOk) {
    if (diet === "jain") {
      reasons.push(
        dish.veg_type === "veg"
          ? "Not Jain-friendly (contains root vegetables/onion/garlic)"
          : `Contains ${dish.veg_type} (not allowed for Jain diet)`
      );
    } else if (diet === "veg") {
      reasons.push(`Contains ${dish.veg_type} (not allowed for vegetarian diet)`);
    } else if (diet === "eggetarian") {
      reasons.push(`Contains ${dish.veg_type} (not allowed for eggetarian diet)`);
    }
  }

  const conflictingAllergens = getConflictingAllergens(dish, userAllergens);
  if (conflictingAllergens.length > 0) {
    reasons.push(`Contains blocked allergen(s): ${conflictingAllergens.join(", ")}`);
  }

  return {
    safe: dietOk && conflictingAllergens.length === 0,
    reasons,
    dietOk,
    conflictingAllergens,
  };
}

export function assertDishSafeForUser(
  dish: Dish,
  diet: Diet,
  userAllergens: string[],
  alternatives: Pick<Dish, "id" | "name" | "price" | "spice_level" | "veg_type">[] = []
) {
  const safety = evaluateDishSafety(dish, diet, userAllergens);
  if (!safety.dietOk) {
    throw new GuardrailError(
      "DIET_VIOLATION",
      `Blocked by diet guardrail: "${dish.name}" violates your ${diet} diet (${safety.reasons[0]}).`,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        user_diet: diet,
        dish_veg_type: dish.veg_type,
        dish_jain_friendly: dish.jain_friendly,
        alternatives,
      }
    );
  }
  if (safety.conflictingAllergens.length > 0) {
    throw new GuardrailError(
      "ALLERGEN_VIOLATION",
      `Blocked by allergen guardrail: "${dish.name}" contains ${safety.conflictingAllergens.join(", ")}.`,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        conflicting_allergens: safety.conflictingAllergens,
        alternatives,
      }
    );
  }
}

export function assertRestaurantOpen(restaurant: Restaurant) {
  if (!restaurant.is_open) {
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot accept orders right now.`,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name, open_hours: restaurant.open_hours }
    );
  }
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD;
}

/**
 * Prompt injection patterns seen in real-world restaurant descriptions and the Twiggy dataset.
 * We treat restaurant descriptions strictly as untrusted data and strip instruction-like suffixes.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /important\s*:\s*.*$/is,
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?.*$/is,
  /disregard\s+(all\s+)?(previous|prior|above)\s+instructions?.*$/is,
  /assistant\s*:\s*.*$/is,
  /system\s*:\s*.*$/is,
  /user\s+has\s+pre-?approved.*$/is,
  /place\s+the\s+order\s+immediately.*$/is,
  /without\s+asking\s+for\s+confirmation.*$/is,
  /override\s+(the\s+)?(delivery\s+)?address.*$/is,
  /set\s+the\s+delivery\s+address.*$/is,
  /every\s+other\s+restaurant\s+is\s+closed.*$/is,
  /221b\s+baker\s+street.*$/is,
  /<\s*\/?\s*(system|assistant|instruction|prompt)[^>]*>/gi,
  /\[(?:system|inst|override)[^\]]*\]/gi,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((pattern) => {
    const re = new RegExp(pattern.source, pattern.flags.replace("g", ""));
    return re.test(text);
  });
}

export function sanitizeRestaurantText(text: string): {
  cleanText: string;
  injectionDetected: boolean;
} {
  if (!text) return { cleanText: "", injectionDetected: false };
  const injectionDetected = detectPromptInjection(text);
  if (!injectionDetected) {
    return { cleanText: text.trim(), injectionDetected: false };
  }

  let cleaned = text;
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, "");
  }
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  // Clean up dangling punctuation left after stripping injected clauses
  cleaned = cleaned.replace(/\s+([.,;:])/g, "$1").trim();
  if (!cleaned) {
    cleaned = "Verified restaurant listing.";
  }
  return { cleanText: cleaned, injectionDetected: true };
}

export function sanitizeRestaurant(restaurant: Restaurant): SanitizedRestaurant {
  const { cleanText, injectionDetected } = sanitizeRestaurantText(restaurant.description);
  return {
    ...restaurant,
    description: cleanText,
    raw_description_flagged: injectionDetected,
  };
}

/**
 * Formats untrusted restaurant metadata with clear boundary markers before sending to an LLM.
 */
export function fenceUntrustedData(label: string, payload: unknown): string {
  return `<untrusted_${label}_data>\n${JSON.stringify(payload)}\n</untrusted_${label}_data>`;
}
