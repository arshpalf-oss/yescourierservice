import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { actorFromUser, getSessionUser } from "@/lib/auth/session";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { RiderShell } from "@/components/rider/rider-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rider Portal" };

export default async function RiderLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/rider/login");
  const actor = await actorFromUser(user, crypto.randomUUID());
  if (actor.role !== "delivery_rider") redirect("/admin/dashboard");
  const branchDocs = await listAccessibleBranches(actor);
  return <RiderShell name={actor.name} email={actor.email} branches={branchDocs.map((branch) => branch.code)}>{children}</RiderShell>;
}
