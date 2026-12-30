import { getAdminSession } from "@/lib/admin";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const [
    users,
    conversations,
    messages,
    blocks,
    deletionRequests,
    totalNotifications,
    totalAttachments,
  ] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        emailVerified: true,
        image: true,
        bio: true,
        lastSeenAt: true,
        createdAt: true,
        accounts: { select: { provider: true } },
        _count: {
          select: {
            memberships: true,
            messages: true,
            blocks: true,
            notifications: true,
          },
        },
      },
    }),
    prisma.conversation.findMany({
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true,
        status: true,
        requestedById: true,
        createdAt: true,
        updatedAt: true,
        members: {
          select: {
            user: { select: { id: true, name: true, username: true, email: true } },
          },
        },
        _count: { select: { messages: true } },
      },
    }),
    prisma.message.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        conversationId: true,
        body: true,
        createdAt: true,
        editedAt: true,
        deletedAt: true,
        sender: { select: { id: true, name: true, username: true, email: true } },
        _count: { select: { attachments: true, reactions: true } },
      },
    }),
    prisma.blockedUser.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        blockerId: true,
        blockedId: true,
        createdAt: true,
        blocker: { select: { id: true, name: true, username: true, email: true } },
        blocked: { select: { id: true, name: true, username: true, email: true } },
      },
    }),
    prisma.accountDeletionRequest.findMany({
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true,
        userId: true,
        reason: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        reviewedAt: true,
        user: { select: { id: true, name: true, username: true, email: true } },
        messages: {
          orderBy: { createdAt: "asc" },
          select: { id: true, senderRole: true, body: true, createdAt: true },
        },
      },
    }),
    prisma.notification.count(),
    prisma.attachment.count(),
  ]);

  const stats = {
    totalUsers: users.length,
    verifiedUsers: users.filter((u) => Boolean(u.emailVerified) || u.accounts.length > 0).length,
    totalConversations: conversations.length,
    pendingRequests: conversations.filter((c) => c.status === "PENDING").length,
    acceptedConversations: conversations.filter((c) => c.status === "ACCEPTED").length,
    declinedRequests: conversations.filter((c) => c.status === "DECLINED").length,
    totalMessages: messages.length,
    totalNotifications,
    totalAttachments,
    totalBlocks: blocks.length,
    pendingDeletionRequests: deletionRequests.filter((r) => r.status === "PENDING").length,
  };

  return Response.json({
    adminEmail: admin.email,
    stats,
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username,
      email: u.email,
      emailVerified: u.emailVerified,
      image: u.image,
      bio: u.bio,
      lastSeenAt: u.lastSeenAt,
      createdAt: u.createdAt,
      providers: u.accounts.map((a) => a.provider),
      counts: u._count,
    })),
    conversations,
    messages,
    blocks,
    deletionRequests,
  });
}
