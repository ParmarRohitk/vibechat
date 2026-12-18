import { prisma } from "@/lib/prisma";

export async function getConversationMembership(conversationId: string, userId: string) {
  return prisma.conversationMember.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
    select: {
      id: true,
      conversation: { select: { status: true, requestedById: true } },
    },
  });
}

export async function isConversationMember(conversationId: string, userId: string) {
  return Boolean(await getConversationMembership(conversationId, userId));
}

export async function isConversationAccepted(conversationId: string, userId: string) {
  const membership = await getConversationMembership(conversationId, userId);
  return membership?.conversation.status === "ACCEPTED";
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
