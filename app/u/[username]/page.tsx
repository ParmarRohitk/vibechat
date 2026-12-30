import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { normalizeUsername } from "@/lib/username";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ username: string }> };

export default async function SharedProfilePage({ params }: Props) {
  const { username: rawUsername } = await params;
  const normalized = normalizeUsername(decodeURIComponent(rawUsername));
  const session = await auth();

  if (!normalized || normalized.length < 3 || !/^[a-z0-9_]+$/.test(normalized)) {
    redirect(session?.user?.id ? "/chat" : "/login");
  }

  if (!session?.user?.id) {
    redirect(`/login?next=${encodeURIComponent(`/u/${normalized}`)}`);
  }

  redirect(`/chat?profile=${encodeURIComponent(normalized)}`);
}
