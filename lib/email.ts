import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

function isLocalOrigin(value: string) {
  try {
    const { hostname } = new URL(value);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function getRequestOrigin(request?: Request) {
  if (!request) return undefined;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host")?.trim();
  if (host) {
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(request.url).protocol.replace(":", "");
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

export function resolveLiveAuthUrl() {
  const isProd = process.env.NODE_ENV === "production";
  const live = process.env.LIVE_AUTH_URL?.trim();
  const authUrl = process.env.AUTH_URL?.trim();
  const nextAuthUrl = process.env.NEXTAUTH_URL?.trim();
  const vercelUrl = process.env.VERCEL_URL?.trim() ? `https://${process.env.VERCEL_URL.trim()}` : undefined;

  if (isProd) {
    if (live) return live;
    if (authUrl && !isLocalOrigin(authUrl)) return authUrl;
    return nextAuthUrl || vercelUrl;
  }

  return authUrl || nextAuthUrl || live || vercelUrl;
}

export function getAuthBaseUrl(request?: Request) {
  const configured =
    resolveLiveAuthUrl() ||
    getRequestOrigin(request) ||
    process.env.AUTH_URL?.trim();
  if (!configured) {
    throw new Error("Set AUTH_URL or LIVE_AUTH_URL to the public base URL of this app.");
  }
  return new URL(configured);
}

export async function sendAccountEmail(to: string, subject: string, html: string) {
  const from = process.env.EMAIL_FROM;
  if (!resend || !from) {
    throw new Error("Email is not configured. Set RESEND_API_KEY and EMAIL_FROM.");
  }

  const { error } = await resend.emails.send({ from, to, subject, html });
  if (error) throw new Error(`Could not send account email: ${error.message}`);
}
