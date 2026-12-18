import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ChatShell } from "@/components/chat-shell";

export default async function ChatPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const account = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, username: true, email: true, image: true },
  });
  if (!account) redirect("/login");

  return (
    <ChatShell
      user={{
        id: account.id,
        name: account.name ?? "VibeChat member",
        username: account.username ?? null,
        email: account.email ?? "",
        image: account.image ?? null,
      }}
    />
  );
}
