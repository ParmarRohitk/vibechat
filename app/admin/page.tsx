import { getAdminEmail, getAdminSession } from "@/lib/admin";
import { AdminDashboard } from "@/components/admin-dashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getAdminSession();
  return (
    <AdminDashboard
      adminEmail={getAdminEmail()}
      initialAuthenticated={Boolean(session)}
    />
  );
}
