/** HTTP header entry used in Next.js header config and route helpers. */
export type HeaderEntry = { key: string; value: string };

/** Protected path prefixes that must never be cached by browsers or intermediaries. */
export const PROTECTED_PATH_PREFIXES = ["/chat", "/api", "/admin"] as const;

/** Strict response headers applied to /chat, /api, and /admin routes. */
export const PROTECTED_ROUTE_HEADERS: HeaderEntry[] = [
  { key: "Cache-Control", value: "no-store, max-age=0" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

/** Minimal referrer-privacy header applied to all non-protected routes. */
export const DEFAULT_ROUTE_HEADERS: HeaderEntry[] = [
  { key: "Referrer-Policy", value: "no-referrer" },
];

/** Clear-Site-Data header returned on logout (omits "cookies" since cookies are cleared explicitly). */
export const LOGOUT_CLEAR_SITE_DATA_HEADER = '"cache", "storage"';

/** Non-sensitive client storage keys permitted in localStorage/sessionStorage (no messages, usernames, or tokens). */
export const ALLOWED_CLIENT_STORAGE_KEYS = [
  "vibe-theme",
  "vibe-reduced-motion",
] as const;

/** Set of permitted opaque query parameter names for safe internal URLs. */
const SAFE_QUERY_KEYS = new Set(["id", "tab", "action"]);

/** Returns true when a pathname belongs to a protected route prefix. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Builds a safe internal URL keeping only allowed opaque query keys and stripping sensitive values. */
export function buildSafeUrl(
  pathname: string,
  params?: Record<string, string | undefined | null>,
): string {
  const safePath = pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/chat";
  const basePath = safePath.split("?")[0] || "/chat";
  if (!params) return basePath;

  const query = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(params)) {
    if (!SAFE_QUERY_KEYS.has(key)) continue;
    const value = rawValue?.trim();
    if (!value) continue;
    // Reject obvious emails, tokens, or whitespace-containing message text
    if (value.includes("@") || /\s/.test(value) || value.length > 64) continue;
    query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
