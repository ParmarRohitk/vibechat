import { prisma } from "@/lib/prisma";

export async function isConversationMember(conversationId: string, userId: string) {
  const membership = await prisma.conversationMember.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
    select: { id: true },
  });
  return Boolean(membership);
}

export async function isBlockedBetween(firstUserId: string, secondUserId: string) {
  const block = await prisma.blockedUser.findFirst({
    where: {
      OR: [
        { blockerId: firstUserId, blockedId: secondUserId },
        { blockerId: secondUserId, blockedId: firstUserId },
      ],
    },
    select: { blockerId: true },
  });
  return Boolean(block);
}
