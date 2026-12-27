import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrderHistoryForUser, placeOrderForUser } from "@/lib/commerce";
import { handleApiError, requireAuth } from "@/lib/request-auth";

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional(),
});

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const orders = await getOrderHistoryForUser(auth.user);
    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const body = await req.json();
    const parsed = placeOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "CONFIRMATION_REQUIRED",
          message: "confirmation_id from POST /api/orders/preview is required to place an order.",
        },
        { status: 409 }
      );
    }
    const order = await placeOrderForUser(auth.user, parsed.data.confirmation_id, {
      highValueConfirmed: parsed.data.high_value_confirmed,
    });
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
