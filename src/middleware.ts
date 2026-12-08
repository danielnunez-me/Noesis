import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Gate app UI behind Better Auth session cookie.
 * Public: /login, auth API, webhooks, static assets.
 * API chat/admin still enforce session in route handlers.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/webhooks") ||
    pathname === "/login" ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico" ||
    pathname.startsWith("/register")
  ) {
    // /register redirects in page; allow through so redirect can run
    if (pathname.startsWith("/register")) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next();
  }

  // Protect app pages; leave most APIs to their own auth checks
  const isAppPage =
    pathname === "/" ||
    pathname.startsWith("/inicio") ||
    pathname.startsWith("/chat") ||
    pathname.startsWith("/modulos") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/usuarios") ||
    pathname.startsWith("/datos-manuales") ||
    pathname.startsWith("/settings/datos") ||
    pathname.startsWith("/settings/presets");

  if (!isAppPage) {
    return NextResponse.next();
  }

  const sessionCookie = getSessionCookie(request);
  if (!sessionCookie) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
