import { NextResponse } from "next/server";
import { addDishToCart, previewOrderForUser } from "@/lib/commerce";
import { clearCart, getGroupOrderByCode, updateGroupOrder } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/request-auth";

export async function POST(req: Request, context: { params: Promise<{ code: string }> }) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const { code } = await context.params;
    const group = await getGroupOrderByCode(code);
    if (!group) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Group order not found." }, { status: 404 });
    }
    if (group.hostUserId !== auth.user.id) {
      return NextResponse.json({ error: "FORBIDDEN", message: "Only the group host can move items to checkout." }, { status: 403 });
    }
    if (group.items.length === 0) {
      return NextResponse.json({ error: "EMPTY_CART", message: "No items in this group order yet." }, { status: 400 });
    }

    await clearCart(auth.user.id);
    for (const item of group.items) {
      await addDishToCart(auth.user, item.dish_id, item.quantity, { replaceCartIfDifferentRestaurant: true });
    }
    const preview = await previewOrderForUser(auth.user);
    await updateGroupOrder({ ...group, status: "ORDERED" });

    return NextResponse.json({ preview });
  } catch (err) {
    return handleApiError(err);
  }
}
