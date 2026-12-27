import { NextResponse } from "next/server";
import { cancelOrderForUser } from "@/lib/commerce";
import { handleApiError, requireAuth } from "@/lib/request-auth";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const { id } = await context.params;
    const order = await cancelOrderForUser(auth.user, id);
    return NextResponse.json(order);
  } catch (err) {
    return handleApiError(err);
  }
}
