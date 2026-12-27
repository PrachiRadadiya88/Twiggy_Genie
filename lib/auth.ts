import crypto from "crypto";
import { NextRequest } from "next/server";
import { Diet, PublicUser, User } from "./types";
import { normalizeAllergens, normalizeDiet } from "./guardrails";
import { getCityCenter, normalizeCity } from "./geo";

const FALLBACK_SECRET = "twiggy-genie-dev-secret-change-in-production-v1";
export const AUTH_COOKIE_NAME = "twiggy_token";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecret(): string {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || FALLBACK_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(input: string): string {
  let base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) base64 += "=";
  return Buffer.from(base64, "base64").toString("utf8");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  isEval: boolean;
  iat: number;
  exp: number;
}

export function signToken(user: Pick<User, "id" | "email" | "name" | "city" | "address" | "lat" | "lng" | "diet" | "allergens" | "budget" | "isEval">): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    isEval: user.isEval,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${payloadEncoded}`;
  const sig = crypto.createHmac("sha256", getSecret()).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

export function verifyToken(token: string | null | undefined): TokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  const [header, payloadEncoded, sigEncoded] = parts;
  const data = `${header}.${payloadEncoded}`;
  const expectedSig = base64UrlEncode(crypto.createHmac("sha256", getSecret()).update(data).digest());

  const sigBuf = Buffer.from(sigEncoded, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payloadEncoded)) as TokenPayload;
    if (!parsed.sub || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    const city = normalizeCity(parsed.city);
    const center = getCityCenter(city);
    return {
      ...parsed,
      city,
      address: parsed.address || center.address,
      lat: typeof parsed.lat === "number" ? parsed.lat : center.lat,
      lng: typeof parsed.lng === "number" ? parsed.lng : center.lng,
      diet: normalizeDiet(parsed.diet),
      allergens: normalizeAllergens(parsed.allergens),
      budget: typeof parsed.budget === "number" && parsed.budget > 0 ? parsed.budget : 500,
    };
  } catch {
    return null;
  }
}

export function extractBearerOrCookieToken(req: Request | NextRequest): string | null {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  // Try NextRequest cookie helper if available
  if ("cookies" in req && req.cookies && typeof req.cookies.get === "function") {
    const cookieVal = req.cookies.get(AUTH_COOKIE_NAME)?.value;
    if (cookieVal) return cookieVal;
  }

  // Fallback raw Cookie header parsing
  const cookieHeader = req.headers.get("cookie");
  if (cookieHeader) {
    const pairs = cookieHeader.split(";");
    for (const pair of pairs) {
      const idx = pair.indexOf("=");
      if (idx === -1) continue;
      const key = pair.slice(0, idx).trim();
      if (key === AUTH_COOKIE_NAME) {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }
  }
  return null;
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _ignored, ...pub } = user;
  void _ignored;
  return pub;
}

export function buildCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TOKEN_TTL_SECONDS,
  };
}
