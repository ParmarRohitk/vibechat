import type { NextConfig } from "next";
import { DEFAULT_ROUTE_HEADERS, PROTECTED_ROUTE_HEADERS } from "./lib/privacy";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: DEFAULT_ROUTE_HEADERS,
      },
      {
        source: "/chat",
        headers: PROTECTED_ROUTE_HEADERS,
      },
      {
        source: "/chat/:path*",
        headers: PROTECTED_ROUTE_HEADERS,
      },
      {
        source: "/api/:path*",
        headers: PROTECTED_ROUTE_HEADERS,
      },
      {
        source: "/admin",
        headers: PROTECTED_ROUTE_HEADERS,
      },
      {
        source: "/admin/:path*",
        headers: PROTECTED_ROUTE_HEADERS,
      },
    ];
  },
};

export default nextConfig;
