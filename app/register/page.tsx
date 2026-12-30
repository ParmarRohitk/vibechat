import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/security";
import { AuthForm } from "@/components/auth-form";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ next?: string }> };

export default async function RegisterPage({ searchParams }: Props) {
  const [session, query] = await Promise.all([auth(), searchParams]);
  if (session?.user?.id) {
    redirect(safeRedirectPath(query.next, "/chat"));
  }
  return <AuthForm mode="register" />;
}
