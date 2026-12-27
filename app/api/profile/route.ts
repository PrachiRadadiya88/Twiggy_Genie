import { NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME, buildCookieOptions, signToken, toPublicUser } from "@/lib/auth";
import { updateUserProfile } from "@/lib/db";
import { handleApiError, requireAuth } from "@/lib/request-auth";

const profilePatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address: z.string().min(2).max(240).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().max(50000).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const token = signToken(auth.user);
  return NextResponse.json({ user: toPublicUser(auth.user), token });
}

export async function PATCH(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  try {
    const body = await req.json();
    const parsed = profilePatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", message: "Invalid profile fields", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const updated = await updateUserProfile(auth.user.id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "NOT_FOUND", message: "User not found" }, { status: 404 });
    }

    // Re-issue signed JWT reflecting updated diet/allergens/city/budget!
    const token = signToken(updated);
    const res = NextResponse.json({ user: toPublicUser(updated), token });
    res.cookies.set(AUTH_COOKIE_NAME, token, buildCookieOptions());
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
