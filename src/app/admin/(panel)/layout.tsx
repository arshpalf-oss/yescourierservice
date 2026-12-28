import { requirePageActor } from "@/lib/auth/page";
import { AdminShell } from "@/components/admin/admin-shell";
import { activeLocationData } from "@/lib/domain/active-location";

export const dynamic = "force-dynamic";
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor(crypto.randomUUID());
  const location = await activeLocationData(actor);
  return <AdminShell actor={actor} branches={location.branches} activeBranch={location.activeBranch}>{children}</AdminShell>;
}
