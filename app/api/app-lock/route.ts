import bcrypt from "bcryptjs";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const pinSchema = z.object({
  action: z.enum(["set", "verify"]),
  pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4 to 8 digits."),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const lock = await prisma.appLock.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  return Response.json({ enabled: Boolean(lock), timeout: "on-launch" });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const parsed = pinSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid PIN.", 400);
  }

  if (parsed.data.action === "set") {
    const allowed = await checkRateLimit(`app-lock-set:${session.user.id}`, 10, 60 * 60 * 1000);
    if (!allowed) return errorResponse("Too many PIN updates. Try again later.", 429);
    const pinHash = await bcrypt.hash(parsed.data.pin, 10);
    await prisma.appLock.upsert({
      where: { userId: session.user.id },
      create: { userId: session.user.id, pinHash },
      update: { pinHash },
    });
    return Response.json({ enabled: true, unlocked: true });
  }

  const allowed = await checkRateLimit(`app-lock-verify:${session.user.id}`, 5, 15 * 60 * 1000);
  if (!allowed) {
    return errorResponse("Too many incorrect PIN attempts. Try again in 15 minutes.", 429);
  }

  const existing = await prisma.appLock.findUnique({
    where: { userId: session.user.id },
    select: { pinHash: true },
  });
  if (!existing) {
    return Response.json({ enabled: false, unlocked: true });
  }

  const ok = await bcrypt.compare(parsed.data.pin, existing.pinHash);
  if (!ok) {
    return errorResponse("Incorrect PIN.", 401);
  }
  return Response.json({ enabled: true, unlocked: true });
}

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  await prisma.appLock.deleteMany({ where: { userId: session.user.id } });
  return Response.json({ enabled: false });
}
