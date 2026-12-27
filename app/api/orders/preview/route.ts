import { NextResponse } from "next/server";
import { previewOrderForUser } from "@/lib/commerce";
import { handleApiError, requireAuth } from "@/lib/request-auth";

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const preview = await previewOrderForUser(auth.user);
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
