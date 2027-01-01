import { NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME } from "@/lib/admin";
import { LOGOUT_CLEAR_SITE_DATA_HEADER, PROTECTED_ROUTE_HEADERS } from "@/lib/privacy";

export async function POST() {
  const response = NextResponse.json({ authenticated: false });
  for (const { key, value } of PROTECTED_ROUTE_HEADERS) {
    response.headers.set(key, value);
  }
  response.headers.set("Clear-Site-Data", LOGOUT_CLEAR_SITE_DATA_HEADER);
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
