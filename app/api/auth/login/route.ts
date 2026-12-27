import { NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME, buildCookieOptions, signToken, toPublicUser, verifyPassword } from "@/lib/auth";
import { getUserByEmail } from "@/lib/db";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Please provide valid email and password." }, { status: 400 });
    }

    const user = await getUserByEmail(parsed.data.email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password." }, { status: 401 });
    }

    const token = signToken(user);
    const res = NextResponse.json({ token, user: toPublicUser(user) });
    res.cookies.set(AUTH_COOKIE_NAME, token, buildCookieOptions());
    return res;
  } catch (err) {
    console.error("[auth/login]", err);
    return NextResponse.json({ error: "INTERNAL_ERROR", message: "Unable to sign in." }, { status: 500 });
  }
}
