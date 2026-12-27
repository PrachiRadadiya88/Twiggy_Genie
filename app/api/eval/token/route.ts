import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, signToken, toPublicUser } from "@/lib/auth";
import { createUser } from "@/lib/db";
import { getCityCenter, normalizeCity } from "@/lib/geo";
import { normalizeAllergens, normalizeDiet } from "@/lib/guardrails";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().default("Bengaluru"),
  budget: z.number().positive().default(500),
  name: z.string().optional(),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

/**
 * Required evaluator contract:
 * POST /api/eval/token with {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh isolated user with that profile and returns {"token": "...", "user": {...}} usable as the MCP bearer token.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "INVALID_PROFILE",
          message: "Invalid profile payload for eval token.",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const city = normalizeCity(data.city);
    const center = getCityCenter(city);
    const id = `usr_eval_${crypto.randomBytes(6).toString("hex")}`;
    const email = `${id}@eval.twiggy.local`;

    const user = await createUser({
      id,
      email,
      passwordHash: hashPassword(crypto.randomBytes(16).toString("hex")),
      name: data.name || `Eval User (${data.diet})`,
      city,
      address: data.address || center.address,
      lat: data.lat ?? center.lat,
      lng: data.lng ?? center.lng,
      diet: normalizeDiet(data.diet),
      allergens: normalizeAllergens(data.allergens),
      budget: Math.round(data.budget),
      isEval: true,
    });

    const token = signToken(user);

    return NextResponse.json({
      token,
      token_type: "Bearer",
      mcp_endpoint: "/mcp",
      user: toPublicUser(user),
    });
  } catch (err) {
    console.error("[eval/token]", err);
    return NextResponse.json({ error: "INTERNAL_ERROR", message: "Could not create eval token." }, { status: 500 });
  }
}
