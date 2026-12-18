import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function checkRateLimit(key: string, limit: number, windowMs: number) {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const hashedKey = createHash("sha256").update(key).digest("hex");

  const incremented = await prisma.rateLimit.updateMany({
    where: { key: hashedKey, resetAt: { gt: now }, count: { lt: limit } },
    data: { count: { increment: 1 } },
  });
  if (incremented.count === 1) return true;

  const reset = await prisma.rateLimit.updateMany({
    where: { key: hashedKey, resetAt: { lte: now } },
    data: { count: 1, resetAt },
  });
  if (reset.count === 1) return true;

  const existing = await prisma.rateLimit.findUnique({
    where: { key: hashedKey },
    select: { count: true, resetAt: true },
  });
  if (existing && existing.resetAt > now && existing.count >= limit) {
    return false;
  }

  try {
    await prisma.rateLimit.create({ data: { key: hashedKey, count: 1, resetAt } });
    return true;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
  }

  const raced = await prisma.rateLimit.updateMany({
    where: { key: hashedKey, resetAt: { gt: now }, count: { lt: limit } },
    data: { count: { increment: 1 } },
  });
  return raced.count === 1;
}
