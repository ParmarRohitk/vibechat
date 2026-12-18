import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "vibechat_admin_session";
const ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function getAdminEmail() {
  return (process.env.ADMIN_EMAIL?.trim() || "prkdesign01@gmail.com").toLowerCase();
}

export function isAdminEmail(email: string) {
  return email.trim().toLowerCase() === getAdminEmail();
}

export function getAdminOtpIdentifier(email: string) {
  return `admin-otp:${email.trim().toLowerCase()}`;
}

export function generateOtpCode() {
  return String(randomInt(100000, 1000000));
}

export function hashOtp(email: string, otp: string) {
  return createHash("sha256")
    .update(`${getAdminOtpIdentifier(email)}:${otp.trim()}`)
    .digest("hex");
}

function getSigningSecret() {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is required for admin sessions.");
  }
  return secret;
}

function signPayload(payloadBase64: string) {
  return createHmac("sha256", getSigningSecret()).update(payloadBase64).digest("base64url");
}

export function safeEqual(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function createAdminSessionToken(email: string) {
  const payload = {
    email: email.trim().toLowerCase(),
    role: "admin" as const,
    exp: Date.now() + ADMIN_SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded);
  return `${encoded}.${signature}`;
}

export function verifyAdminSessionToken(token: string | undefined | null) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  let expected: string;
  try {
    expected = signPayload(encoded);
  } catch {
    return null;
  }
  if (!safeEqual(signature, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      email?: string;
      role?: string;
      exp?: number;
    };
    if (
      payload.role !== "admin" ||
      typeof payload.email !== "string" ||
      !isAdminEmail(payload.email) ||
      typeof payload.exp !== "number" ||
      payload.exp <= Date.now()
    ) {
      return null;
    }
    return { email: payload.email, exp: payload.exp };
  } catch {
    return null;
  }
}

export async function getAdminSession() {
  const store = await cookies();
  return verifyAdminSessionToken(store.get(ADMIN_COOKIE_NAME)?.value);
}

export function isHttpsRequest(request: Request) {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return request.url.startsWith("https://");
}
