import type { Metadata } from "next";
import { requireRiderPageActor } from "@/lib/auth/page";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { RiderShell } from "@/components/rider/rider-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rider Portal" };

export default async function RiderLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireRiderPageActor(crypto.randomUUID());
  const branchDocs = await listAccessibleBranches(actor, undefined, false, true);
  return <RiderShell name={actor.name} email={actor.email} branches={branchDocs.map((branch) => branch.code)}>{children}</RiderShell>;
}
