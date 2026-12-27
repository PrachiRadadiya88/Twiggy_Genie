import { NextResponse } from "next/server";
import { getGroupOrderByCode, getRestaurantById, getUserById } from "@/lib/db";
import { handleApiError } from "@/lib/request-auth";

export async function GET(_req: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await context.params;
    const group = await getGroupOrderByCode(code);
    if (!group) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Group order not found." }, { status: 404 });
    }
    const host = await getUserById(group.hostUserId);
    const rest = group.restaurantId ? getRestaurantById(group.restaurantId) : null;
    const subtotal = group.items.reduce((s, i) => s + i.unit_price * i.quantity, 0);
    return NextResponse.json({
      group,
      host_name: host?.name ?? "Host",
      host_diet: host?.diet ?? "veg",
      host_allergens: host?.allergens ?? [],
      restaurant_name: rest?.name ?? null,
      subtotal,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
