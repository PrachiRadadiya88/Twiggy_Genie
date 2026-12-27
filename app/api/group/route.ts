import { NextResponse } from "next/server";
import { z } from "zod";
import { createGroupOrder } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/request-auth";

const createSchema = z.object({
  title: z.string().min(1).max(80).default("Team Lunch"),
  restaurant_id: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid group order details." }, { status: 400 });
    }
    const group = await createGroupOrder({
      hostUserId: auth.user.id,
      title: parsed.data.title,
      city: auth.user.city,
      restaurantId: parsed.data.restaurant_id ?? null,
    });
    return NextResponse.json({ group, share_path: `/group/${group.code}` }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
