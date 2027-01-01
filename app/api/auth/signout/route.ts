import { NextResponse } from "next/server";
import { LOGOUT_CLEAR_SITE_DATA_HEADER, PROTECTED_ROUTE_HEADERS } from "@/lib/privacy";

const AUTH_COOKIES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
  "authjs.callback-url",
  "__Secure-authjs.callback-url",
  "authjs.csrf-token",
  "__Host-authjs.csrf-token",
] as const;

export async function POST() {
  const response = NextResponse.json({ signedOut: true });
  for (const { key, value } of PROTECTED_ROUTE_HEADERS) {
    response.headers.set(key, value);
  }
  response.headers.set("Clear-Site-Data", LOGOUT_CLEAR_SITE_DATA_HEADER);

  for (const name of AUTH_COOKIES) {
    const isSecureCookie = name.startsWith("__Secure-") || name.startsWith("__Host-");
    response.cookies.set({
      name,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureCookie,
      path: "/",
      maxAge: 0,
    });
  }

  return response;
}
