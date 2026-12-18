import { redirect } from "next/navigation";
import { getSessionUser, actorFromUser } from "@/lib/auth/session";
import { AdminShell } from "@/components/admin/admin-shell";
import { listAccessibleBranches } from "@/lib/domain/queries";

export const dynamic = "force-dynamic";
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser(); if (!user) redirect("/admin/login");
  const actor = await actorFromUser(user, crypto.randomUUID());
  if (actor.role === "delivery_rider") redirect("/rider/dashboard");
  const branchDocs = await listAccessibleBranches(actor, undefined, true);
  const branches = branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code }));
  return <AdminShell actor={actor} branches={branches}>{children}</AdminShell>;
}
