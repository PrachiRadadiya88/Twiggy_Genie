import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDishById, getGroupOrderByCode, getRestaurantById, getUserById, updateGroupOrder } from "@/lib/db";
import { assertDishSafeForUser, assertRestaurantOpen, GuardrailError } from "@/lib/guardrails";
import { handleApiError } from "@/lib/request-auth";

const addGroupItemSchema = z.object({
  participant_name: z.string().min(1).max(40),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

export async function POST(req: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await context.params;
    const group = await getGroupOrderByCode(code);
    if (!group) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Group order not found." }, { status: 404 });
    }
    if (group.status !== "OPEN") {
      return NextResponse.json({ error: "INVALID_STATE", message: "This group order is already closed." }, { status: 409 });
    }

    const body = await req.json();
    const parsed = addGroupItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Provide name, dish_id, and quantity." }, { status: 400 });
    }

    const dish = getDishById(parsed.data.dish_id);
    if (!dish) {
      throw new GuardrailError("NOT_FOUND", `Dish ${parsed.data.dish_id} not found.`);
    }
    const rest = getRestaurantById(dish.restaurant_id);
    if (!rest) {
      throw new GuardrailError("NOT_FOUND", `Restaurant ${dish.restaurant_id} not found.`);
    }
    assertRestaurantOpen(rest);

    if (group.restaurantId && group.restaurantId !== rest.id) {
      throw new GuardrailError(
        "RESTAURANT_MISMATCH",
        `This group order is locked to the first restaurant chosen (${getRestaurantById(group.restaurantId)?.name ?? group.restaurantId}).`
      );
    }

    // Enforce host's allergen/diet guardrails so friends can't accidentally violate them!
    const host = await getUserById(group.hostUserId);
    if (host) {
      assertDishSafeForUser(dish, host.diet, host.allergens);
    }

    const nextItems = [
      ...group.items,
      {
        id: `gi_${crypto.randomBytes(4).toString("hex")}`,
        participant_name: parsed.data.participant_name.trim(),
        dish_id: dish.id,
        dish_name: dish.name,
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        unit_price: dish.price,
        quantity: parsed.data.quantity,
        veg_type: dish.veg_type,
        allergens: dish.allergens,
        added_at: new Date().toISOString(),
      },
    ];

    const updated = await updateGroupOrder({
      ...group,
      restaurantId: rest.id,
      items: nextItems,
    });
    return NextResponse.json({ group: updated }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
