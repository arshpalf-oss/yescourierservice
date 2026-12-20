import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, PackageCheck, ScanLine, Truck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { listManifests } from "@/lib/domain/operations-query";
import { canAccessBranch } from "@/lib/auth/scope";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { operationListSchema } from "@/lib/validation/schemas";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dispatch Center" };
const input = (status: string) => operationListSchema.parse({ status, page: 1, limit: 100 });
export default async function DispatchPage() {
  const actor = await requirePageActor(crypto.randomUUID());
  const [drafts, sealed, dispatched, received] = await Promise.all([listManifests(actor, input("draft")), listManifests(actor, input("sealed")), listManifests(actor, input("dispatched")), listManifests(actor, input("received"))]);
  const groups = [
    { title: "Drafts being built", description: "Assign bags, verify physical counts and seal.", records: drafts.manifests.filter((item) => canAccessBranch(actor, item.origin) && hasPermission(actor, PERMISSIONS.manifestManage)), action: "Continue draft", icon: PackageCheck },
    { title: "Ready to dispatch", description: "Sealed manifests waiting for origin dispatch confirmation.", records: sealed.manifests.filter((item) => canAccessBranch(actor, item.origin) && hasPermission(actor, PERMISSIONS.manifestDispatch)), action: "Review & dispatch", icon: Truck },
    { title: "Incoming line-haul", description: "Dispatched manifests awaiting destination receipt scans.", records: dispatched.manifests.filter((item) => canAccessBranch(actor, item.destination) && hasPermission(actor, PERMISSIONS.manifestReceive)), action: "Receive & reconcile", icon: ScanLine },
    { title: "Receipt reconciliation", description: "Received manifests with counts and exceptions to review.", records: received.manifests.filter((item) => canAccessBranch(actor, item.destination) && hasPermission(actor, PERMISSIONS.manifestReconcile)), action: "Resolve & reconcile", icon: PackageCheck },
  ];
  return <div><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Origin → destination</p><h1 className="admin-title mt-1">Dispatch center</h1><p className="admin-subtitle">Action queues are filtered by your current permissions and physical branch/region scope.</p></div><Link href="/admin/scan" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 transition-all duration-200 hover:bg-accent-700 px-4 text-sm font-bold text-white"><ScanLine className="mr-2 h-4 w-4" />Scan workbench</Link></div><div className="mt-7 grid gap-6 xl:grid-cols-2">{groups.map((group) => <section key={group.title} className="card overflow-hidden"><div className="flex items-start gap-3 border-b bg-slate-50/70 p-5"><span className="rounded-xl bg-brand-50 p-2.5 text-brand-700"><group.icon className="h-5 w-5" /></span><div><h2 className="font-bold">{group.title} <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-xs">{group.records.length}</span></h2><p className="mt-1 text-xs leading-5 text-slate-500">{group.description}</p></div></div><div className="divide-y">{group.records.length ? group.records.map((manifest) => <Link href={`/admin/manifests/${manifest._id}`} key={manifest._id} className="block p-5 transition hover:bg-brand-50/40"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-sm font-black text-brand-700">{manifest.manifestNumber}</p><p className="mt-2 text-sm font-semibold">{manifest.origin.code} → {manifest.destination.code}</p><p className="mt-1 text-xs text-slate-400">{manifest.route?.code} · {formatDate(manifest.createdAt, true)}</p></div><StatusBadge status={manifest.status} /></div><div className="mt-3 flex items-center justify-between text-xs"><span>{manifest.expectedParcelCount} expected · {manifest.discrepancies.length} discrepancies</span><span className="inline-flex items-center font-bold text-brand-700">{group.action}<ArrowRight className="ml-1 h-3.5 w-3.5" /></span></div></Link>) : <EmptyState title="Queue clear" description="No manifests currently require this action in your authorized scope." />}</div></section>)}</div><div className="mt-6"><Link href="/admin/manifests" className="text-sm font-bold text-brand-700">View all manifests and historical records →</Link></div></div>;
}
