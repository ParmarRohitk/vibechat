import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getActiveDeletionRequest } from "@/lib/account-status";
import { prisma } from "@/lib/prisma";
import { ChatShell } from "@/components/chat-shell";
import { DeletionPendingScreen } from "@/components/deletion-pending-screen";
import { AppLockGate } from "@/components/app-lock-gate";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const [account, activeDeletion] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, name: true, username: true, email: true, image: true },
    }),
    getActiveDeletionRequest(session.user.id),
  ]);
  if (!account) redirect("/login");

  if (activeDeletion) {
    return (
      <DeletionPendingScreen
        username={account.username ?? null}
        initialRequest={{
          id: activeDeletion.id,
          reason: activeDeletion.reason,
          status: activeDeletion.status,
          createdAt: activeDeletion.createdAt.toISOString(),
          updatedAt: activeDeletion.updatedAt.toISOString(),
          messages: activeDeletion.messages.map((m) => ({
            id: m.id,
            senderRole: m.senderRole,
            body: m.body,
            createdAt: m.createdAt.toISOString(),
          })),
        }}
      />
    );
  }

  return (
    <AppLockGate>
      <ChatShell
        user={{
          id: account.id,
          name: account.name ?? "VibeChat member",
          username: account.username ?? null,
          email: account.email ?? "",
          image: account.image ?? null,
        }}
      />
    </AppLockGate>
  );
}
