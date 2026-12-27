import { NextResponse } from "next/server";
import { getCartSummary } from "@/lib/commerce";
import { clearCart } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/request-auth";

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const cart = await getCartSummary(auth.user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    await clearCart(auth.user.id);
    const cart = await getCartSummary(auth.user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
