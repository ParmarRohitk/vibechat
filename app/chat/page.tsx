import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ChatShell } from "@/components/chat-shell";

export default async function ChatPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  return (
    <ChatShell
      user={{
        id: session.user.id,
        name: session.user.name ?? "VibeChat member",
        email: session.user.email ?? "",
        image: session.user.image ?? null,
      }}
    />
  );
}
