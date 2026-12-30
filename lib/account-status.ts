import { prisma } from "@/lib/prisma";

export const DELETION_REASONS = [
  "Privacy or security concerns",
  "Not using VibeChat anymore",
  "Created a duplicate account",
  "Too many notifications or messages",
  "Switching to another account",
  "Other reason",
] as const;

export async function getActiveDeletionRequest(userId: string) {
  return prisma.accountDeletionRequest.findFirst({
    where: { userId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      reason: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      messages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          senderRole: true,
          body: true,
          createdAt: true,
        },
      },
    },
  });
}

export async function hasPendingDeletionRequest(userId: string) {
  const found = await prisma.accountDeletionRequest.findFirst({
    where: { userId, status: "PENDING" },
    select: { id: true },
  });
  return Boolean(found);
}
