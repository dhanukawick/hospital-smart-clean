import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ACCESS_COOKIE = "evs_access_granted";

export function middleware(request: NextRequest) {
  const granted = request.cookies.get(ACCESS_COOKIE)?.value === "true";
  if (granted) {
    return NextResponse.next();
  }

  const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  const url = request.nextUrl.clone();
  url.pathname = "/access";
  url.searchParams.set("next", nextPath);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/scan/:path*", "/cleaner/queue", "/admin/dashboard"],
};
