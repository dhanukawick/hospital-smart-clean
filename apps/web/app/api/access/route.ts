import { NextResponse } from "next/server";

const ACCESS_COOKIE = "evs_access_granted";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export async function POST(request: Request) {
  let pin = "";
  try {
    const body = (await request.json()) as { pin?: unknown };
    pin = typeof body.pin === "string" ? body.pin.trim() : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  const expected = process.env.INTERNAL_ACCESS_PIN?.trim();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "Access PIN is not configured on the server" },
      { status: 503 }
    );
  }

  if (!pin || pin !== expected) {
    return NextResponse.json({ ok: false, error: "Incorrect PIN" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(ACCESS_COOKIE, "true", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return res;
}
