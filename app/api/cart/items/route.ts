import { NextResponse } from "next/server";
import { z } from "zod";
import { addDishToCart } from "@/lib/commerce";
import { handleApiError, requireAuth } from "@/lib/request-auth";

const addSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  replace_cart_if_different_restaurant: z.boolean().optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const body = await req.json();
    const parsed = addSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Provide a valid dish_id and quantity." }, { status: 400 });
    }
    const cart = await addDishToCart(auth.user, parsed.data.dish_id, parsed.data.quantity, {
      replaceCartIfDifferentRestaurant: parsed.data.replace_cart_if_different_restaurant,
    });
    return NextResponse.json(cart, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
