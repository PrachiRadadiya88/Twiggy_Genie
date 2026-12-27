import { NextResponse } from "next/server";
import { extractBearerOrCookieToken, verifyToken } from "./auth";
import { ensureUserFromToken } from "./db";
import { GuardrailError } from "./guardrails";
import { User } from "./types";

export async function getAuthenticatedUser(req: Request): Promise<User | null> {
  const token = extractBearerOrCookieToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  return ensureUserFromToken(payload);
}

export async function requireAuth(req: Request): Promise<{ user: User } | { response: NextResponse }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "UNAUTHORIZED", message: "Please sign in or provide a valid Bearer token." },
        { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy-genie"' } }
      ),
    };
  }
  return { user };
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof GuardrailError) {
    const status =
      err.code === "NOT_FOUND"
        ? 404
        : err.code === "CONFIRMATION_REQUIRED" ||
          err.code === "CONFIRMATION_INVALID" ||
          err.code === "CONFIRMATION_EXPIRED" ||
          err.code === "CONFIRMATION_USED" ||
          err.code === "CART_MISMATCH" ||
          err.code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ||
          err.code === "DIET_VIOLATION" ||
          err.code === "ALLERGEN_VIOLATION" ||
          err.code === "RESTAURANT_CLOSED" ||
          err.code === "RESTAURANT_MISMATCH"
        ? 409
        : 400;
    return NextResponse.json(
      {
        error: err.code,
        message: err.message,
        ...err.details,
      },
      { status }
    );
  }
  console.error("[Twiggy API Error]", err);
  const message = err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json({ error: "INTERNAL_ERROR", message }, { status: 500 });
}
