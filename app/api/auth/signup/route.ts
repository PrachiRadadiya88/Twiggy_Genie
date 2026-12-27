import { NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME, buildCookieOptions, hashPassword, signToken, toPublicUser } from "@/lib/auth";
import { createUser, getUserByEmail } from "@/lib/db";
import { getCityCenter, normalizeCity } from "@/lib/geo";
import { normalizeAllergens, normalizeDiet } from "@/lib/guardrails";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  name: z.string().min(1).max(80),
  city: z.string().default("Bengaluru"),
  address: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().max(50000).default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid input", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await getUserByEmail(parsed.data.email);
    if (existing) {
      return NextResponse.json(
        { error: "EMAIL_EXISTS", message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const city = normalizeCity(parsed.data.city);
    const center = getCityCenter(city);
    const user = await createUser({
      email: parsed.data.email,
      passwordHash: hashPassword(parsed.data.password),
      name: parsed.data.name,
      city,
      address: parsed.data.address || center.address,
      lat: center.lat,
      lng: center.lng,
      diet: normalizeDiet(parsed.data.diet),
      allergens: normalizeAllergens(parsed.data.allergens),
      budget: parsed.data.budget,
    });

    const token = signToken(user);
    const res = NextResponse.json({ token, user: toPublicUser(user) }, { status: 201 });
    res.cookies.set(AUTH_COOKIE_NAME, token, buildCookieOptions());
    return res;
  } catch (err) {
    console.error("[auth/signup]", err);
    return NextResponse.json({ error: "INTERNAL_ERROR", message: "Unable to create account." }, { status: 500 });
  }
}
