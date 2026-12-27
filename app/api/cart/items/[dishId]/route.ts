import { NextResponse } from "next/server";
import { z } from "zod";
import { getCartSummary, updateCartItemQuantity } from "@/lib/commerce";
import { removeCartItem } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/request-auth";

const patchSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export async function PATCH(req: Request, context: { params: Promise<{ dishId: string }> }) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const { dishId } = await context.params;
    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid quantity." }, { status: 400 });
    }
    const cart = await updateCartItemQuantity(auth.user, dishId.toUpperCase(), parsed.data.quantity);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ dishId: string }> }) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const { dishId } = await context.params;
    await removeCartItem(auth.user.id, dishId.toUpperCase());
    const cart = await getCartSummary(auth.user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
