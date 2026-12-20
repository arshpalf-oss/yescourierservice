import { requirePageActor } from "@/lib/auth/page";
import { AdminShell } from "@/components/admin/admin-shell";
import { listAccessibleBranches } from "@/lib/domain/queries";

export const dynamic = "force-dynamic";
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor(crypto.randomUUID());
  const branchDocs = await listAccessibleBranches(actor, undefined, true);
  const branches = branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code }));
  return <AdminShell actor={actor} branches={branches}>{children}</AdminShell>;
}
