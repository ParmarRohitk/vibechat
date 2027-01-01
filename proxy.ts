import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildSecurityHeaders, isSameOriginRequest } from "@/lib/security";
import { isProtectedPath, PROTECTED_ROUTE_HEADERS } from "@/lib/privacy";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUTH_PAGES = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
]);

function applySecurityHeaders(response: NextResponse, request: NextRequest) {
  const isHttps =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https" ||
    request.nextUrl.protocol === "https:";
  const headers = buildSecurityHeaders(isHttps);
  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value);
  }
  if (isProtectedPath(request.nextUrl.pathname)) {
    for (const { key, value } of PROTECTED_ROUTE_HEADERS) {
      response.headers.set(key, value);
    }
  }
  return response;
}

function hasSessionCookie(request: NextRequest) {
  return Boolean(
    request.cookies.get("__Secure-authjs.session-token")?.value ||
      request.cookies.get("authjs.session-token")?.value ||
      request.cookies.get("__Secure-next-auth.session-token")?.value ||
      request.cookies.get("next-auth.session-token")?.value,
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Reject cross-origin mutating API calls (CSRF defense-in-depth).
  // Auth.js routes handle their own CSRF token validation.
  if (
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/auth/") &&
    MUTATING_METHODS.has(request.method) &&
    !isSameOriginRequest(request)
  ) {
    return applySecurityHeaders(
      NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 }),
      request,
    );
  }

  // Fast redirect for unauthenticated access to /chat
  if (pathname === "/chat" || pathname.startsWith("/chat/")) {
    if (!hasSessionCookie(request)) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/login", request.url)),
        request,
      );
    }
  }

  // Avoid flashing auth pages to users who appear to have an active session.
  // Authoritative verification happens in the page server components via auth().
  if (AUTH_PAGES.has(pathname) && hasSessionCookie(request)) {
    return applySecurityHeaders(
      NextResponse.next(),
      request,
    );
  }

  return applySecurityHeaders(NextResponse.next(), request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
