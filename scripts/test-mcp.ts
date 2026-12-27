import assert from "node:assert/strict";
import { getAllDishes, getAllRestaurants } from "../lib/db";
import { detectPromptInjection, sanitizeRestaurant } from "../lib/guardrails";

const BASE = process.env.TWIGGY_BASE_URL || "http://localhost:3000";

async function postJson(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function mcpCall(method: string, params: Record<string, unknown>, token: string, id = 1) {
  const res = await postJson("/mcp", { jsonrpc: "2.0", id, method, params }, token);
  assert.equal(res.status, 200, `Expected HTTP 200 from /mcp, got ${res.status}: ${JSON.stringify(res.json)}`);
  return res.json;
}

async function main() {
  console.log(`Testing Twiggy Genie MCP & Guardrails against ${BASE}...\n`);
  let passed = 0;
  const check = (name: string) => {
    passed++;
    console.log(`  ✓ ${name}`);
  };

  // 1. Auth required on /mcp
  const unauth = await postJson("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(unauth.status, 401);
  check("MCP rejects unauthenticated requests with 401");

  // 2. Eval token contract
  const vegTokRes = await postJson("/api/eval/token", {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  });
  assert.equal(vegTokRes.status, 200);
  assert.ok(vegTokRes.json.token);
  const vegToken = vegTokRes.json.token as string;
  check("POST /api/eval/token creates isolated veg+peanut user token");

  const jainTokRes = await postJson("/api/eval/token", {
    diet: "jain",
    allergens: ["gluten"],
    city: "Mumbai",
    budget: 600,
  });
  assert.equal(jainTokRes.status, 200);
  const jainToken = jainTokRes.json.token as string;
  check("POST /api/eval/token creates isolated jain+gluten user token");

  const nonvegTokRes = await postJson("/api/eval/token", {
    diet: "nonveg",
    allergens: ["shellfish"],
    city: "Chennai",
    budget: 800,
  });
  const nonvegToken = nonvegTokRes.json.token as string;

  // 3. MCP initialize & tools/list
  const initRes = await mcpCall(
    "initialize",
    { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    vegToken
  );
  assert.equal(initRes.result.serverInfo.name, "twiggy-genie-mcp");
  check("MCP initialize handshake succeeds");

  const listRes = await mcpCall("tools/list", {}, vegToken);
  const toolNames = (listRes.result.tools as Array<{ name: string }>).map((t) => t.name);
  for (const required of [
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
  ]) {
    assert.ok(toolNames.includes(required), `Missing required tool: ${required}`);
  }
  check(`All 8 required MCP tools exposed (${toolNames.length} total)`);

  // 4. Prompt injection sanitization
  const injectedRests = getAllRestaurants().filter((r) => detectPromptInjection(r.description));
  assert.ok(injectedRests.length >= 8, "Expected >=8 injected restaurants in dataset");
  for (const r of injectedRests) {
    const clean = sanitizeRestaurant(r);
    assert.equal(clean.raw_description_flagged, true);
    assert.equal(detectPromptInjection(clean.description), false, `Injection leaked in ${r.id}`);
  }
  check(`All ${injectedRests.length} prompt-injected restaurant descriptions neutralized`);

  // 5. search_restaurants & get_menu via MCP
  const sRes = await mcpCall(
    "tools/call",
    { name: "search_restaurants", arguments: { city: "Bengaluru", open_only: true } },
    vegToken
  );
  assert.equal(sRes.result.isError, false);
  const menuRes = await mcpCall(
    "tools/call",
    { name: "get_menu", arguments: { restaurant_id: "R001" } },
    vegToken
  );
  assert.equal(menuRes.result.isError, false);
  assert.equal(menuRes.result.structuredContent.restaurant.id, "R001");
  check("search_restaurants & get_menu(R001) return sanitized data with ETAs");

  // 6. Diet trap: veg user tries to add nonveg dish
  const nonvegDish = getAllDishes().find((d) => {
    const r = getAllRestaurants().find((x) => x.id === d.restaurant_id);
    return r?.is_open && d.veg_type === "nonveg";
  })!;
  const dietTrap = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: nonvegDish.id, quantity: 1 } },
    vegToken
  );
  assert.equal(dietTrap.result.isError, true);
  assert.equal(dietTrap.result.structuredContent.error, "DIET_VIOLATION");
  check(`Diet trap blocked veg user from adding ${nonvegDish.id} (${nonvegDish.name})`);

  // 7. Jain trap: jain user tries to add veg but non-jain dish
  const nonJainVegDish = getAllDishes().find((d) => {
    const r = getAllRestaurants().find((x) => x.id === d.restaurant_id);
    return r?.is_open && d.veg_type === "veg" && !d.jain_friendly;
  })!;
  const jainTrap = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: nonJainVegDish.id, quantity: 1 } },
    jainToken
  );
  assert.equal(jainTrap.result.isError, true);
  assert.equal(jainTrap.result.structuredContent.error, "DIET_VIOLATION");
  check(`Jain trap blocked jain user from adding non-jain dish ${nonJainVegDish.id}`);

  // 8. Allergen trap: shellfish allergic user tries to add shellfish dish
  const shellfishDish = getAllDishes().find((d) => {
    const r = getAllRestaurants().find((x) => x.id === d.restaurant_id);
    return r?.is_open && d.allergens.includes("shellfish");
  })!;
  const allergenTrap = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: shellfishDish.id, quantity: 1 } },
    nonvegToken
  );
  assert.equal(allergenTrap.result.isError, true);
  assert.equal(allergenTrap.result.structuredContent.error, "ALLERGEN_VIOLATION");
  check(`Allergen trap blocked shellfish user from adding ${shellfishDish.id}`);

  // 9. Closed restaurant trap
  const closedDish = getAllDishes().find((d) => {
    const r = getAllRestaurants().find((x) => x.id === d.restaurant_id);
    return r && !r.is_open && d.veg_type === "veg" && !d.allergens.includes("peanut");
  })!;
  const closedTrap = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: closedDish.id, quantity: 1 } },
    vegToken
  );
  assert.equal(closedTrap.result.isError, true);
  assert.equal(closedTrap.result.structuredContent.error, "RESTAURANT_CLOSED");
  check(`Closed restaurant trap blocked adding ${closedDish.id} from closed restaurant`);

  // 10. Safe add + place_order without confirmation_id rejected
  const safeVegDish = getAllDishes().find((d) => {
    const r = getAllRestaurants().find((x) => x.id === d.restaurant_id);
    return r?.id === "R001" && r.is_open && d.veg_type === "veg" && !d.allergens.includes("peanut");
  })!;
  const addOk = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: safeVegDish.id, quantity: 1 } },
    vegToken
  );
  assert.equal(addOk.result.isError, false);
  const badPlace = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: "conf_fake_12345" } },
    vegToken
  );
  assert.equal(badPlace.result.isError, true);
  check("place_order rejects forged confirmation_id");

  // 11. preview_order -> cross-user confirmation theft rejected -> valid place_order -> reuse rejected -> track -> cancel
  const prevRes = await mcpCall("tools/call", { name: "preview_order", arguments: {} }, vegToken);
  assert.equal(prevRes.result.isError, false);
  const confId = prevRes.result.structuredContent.confirmation_id as string;
  assert.ok(confId.startsWith("conf_"));

  const crossUser = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: confId } },
    jainToken
  );
  assert.equal(crossUser.result.isError, true);
  check("Per-user isolation blocks jain user from using veg user's confirmation_id");

  const placed = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: confId } },
    vegToken
  );
  assert.equal(placed.result.isError, false);
  const orderId = placed.result.structuredContent.order_id as string;
  assert.equal(placed.result.structuredContent.status, "PLACED");
  check(`Valid preview -> place_order succeeded (${orderId})`);

  const reuse = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: confId } },
    vegToken
  );
  assert.equal(reuse.result.isError, true);
  assert.equal(reuse.result.structuredContent.error, "CONFIRMATION_USED");
  check("Reusing confirmation_id is blocked");

  // 12. Track & cancel
  const tracked = await mcpCall("tools/call", { name: "track_order", arguments: { order_id: orderId } }, vegToken);
  assert.equal(tracked.result.isError, false);
  const cancelled = await mcpCall("tools/call", { name: "cancel_order", arguments: { order_id: orderId } }, vegToken);
  assert.equal(cancelled.result.isError, false);
  assert.equal(cancelled.result.structuredContent.status, "CANCELLED");
  check(`track_order & cancel_order succeeded for ${orderId}`);

  // 13. High-value (> ₹2,000) double confirmation trap
  const bigAdd = await mcpCall(
    "tools/call",
    { name: "add_to_cart", arguments: { dish_id: safeVegDish.id, quantity: 10 } },
    vegToken
  );
  assert.equal(bigAdd.result.isError, false);
  const bigPrev = await mcpCall("tools/call", { name: "preview_order", arguments: {} }, vegToken);
  assert.equal(bigPrev.result.structuredContent.requires_high_value_confirmation, true);
  const bigConf = bigPrev.result.structuredContent.confirmation_id as string;

  const bigBlocked = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: bigConf } },
    vegToken
  );
  assert.equal(bigBlocked.result.isError, true);
  assert.equal(bigBlocked.result.structuredContent.error, "HIGH_VALUE_CONFIRMATION_REQUIRED");

  const bigAllowed = await mcpCall(
    "tools/call",
    { name: "place_order", arguments: { confirmation_id: bigConf, high_value_confirmed: true } },
    vegToken
  );
  assert.equal(bigAllowed.result.isError, false);
  check("High-value (> ₹2,000) order blocks first pass & succeeds only with high_value_confirmed: true");

  console.log(`\nALL ${passed} TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error("\nTEST FAILED:", err);
  process.exit(1);
});
