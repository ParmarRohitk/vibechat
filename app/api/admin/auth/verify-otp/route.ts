import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  getAdminOtpIdentifier,
  hashOtp,
  isAdminEmail,
  isHttpsRequest,
  safeEqual,
} from "@/lib/admin";
import { errorResponse, getClientAddress } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().trim().email().max(254),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit OTP code."),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid OTP details.");
  }

  const email = parsed.data.email.toLowerCase();
  if (!isAdminEmail(email)) {
    return errorResponse("This email is not authorized for admin login.", 403);
  }

  if (!(await checkRateLimit(`admin-otp-verify:${getClientAddress(request)}`, 10, 15 * 60 * 1000))) {
    return errorResponse("Too many verification attempts. Try again later.", 429);
  }

  const identifier = getAdminOtpIdentifier(email);
  const record = await prisma.verificationToken.findFirst({
    where: { identifier },
    orderBy: { expires: "desc" },
  });

  if (!record || record.expires <= new Date()) {
    await prisma.verificationToken.deleteMany({ where: { identifier } });
    return errorResponse("OTP expired or not found. Request a new code.", 400);
  }

  const expectedHash = hashOtp(email, parsed.data.otp);
  if (!safeEqual(record.token, expectedHash)) {
    return errorResponse("Invalid OTP code. Please try again.", 400);
  }

  await prisma.verificationToken.deleteMany({ where: { identifier } });

  const token = createAdminSessionToken(email);
  const response = NextResponse.json({ authenticated: true, email });
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return response;
}
