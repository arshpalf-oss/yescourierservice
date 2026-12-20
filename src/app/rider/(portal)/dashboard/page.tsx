import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, MapPin, PackageCheck, Route } from "lucide-react";
import { requireRiderPageActor } from "@/lib/auth/page";
import { listDeliveryRuns } from "@/lib/domain/operations-query";
import { operationListSchema } from "@/lib/validation/schemas";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My Delivery Runs" };

export default async function RiderDashboardPage() {
  const actor = await requireRiderPageActor(crypto.randomUUID());
  const query = (status: string) => operationListSchema.parse({ status, page: 1, limit: 100 });
  const [drafts, assigned, handedOver, inProgress, completed, reconciled] = await Promise.all([
    listDeliveryRuns(actor, query("draft")), listDeliveryRuns(actor, query("assigned")),
    listDeliveryRuns(actor, query("handed_over")), listDeliveryRuns(actor, query("in_progress")),
    listDeliveryRuns(actor, query("completed")), listDeliveryRuns(actor, query("reconciled")),
  ]);
  const active = [...drafts.runs, ...assigned.runs, ...handedOver.runs, ...inProgress.runs].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const recent = [...completed.runs, ...reconciled.runs].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 20);
  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-[.16em] text-accent-600">Rider workspace</p><h1 className="admin-title mt-1">Good day, {actor.name.split(" ")[0]}</h1><p className="admin-subtitle">Only runs assigned to you at your authorized branches appear here.</p></div><div className="rounded-2xl bg-ink px-5 py-4 text-white"><p className="text-3xl font-black">{active.length}</p><p className="text-xs text-white/60">Active assigned run{active.length === 1 ? "" : "s"}</p></div></div>
      <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-900"><strong>Before starting:</strong> confirm the branch has completed the full physical handover. Use each parcel card for delivery, failed-attempt, collection, and physical-return actions.</div>
      <section id="active-runs" className="mt-7 scroll-mt-32"><h2 className="flex items-center gap-2 text-lg font-black"><Route className="h-5 w-5 text-brand-600" />Active runs</h2>{active.length ? <div className="mt-4 grid gap-4 md:grid-cols-2">{active.map((run) => <Link href={`/rider/runs/${run._id}`} key={run._id} className="card interactive-card block p-5"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-sm font-black text-brand-700">{run.runNumber}</p><p className="mt-2 flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-slate-400" />{run.branch.name} ({run.branch.code})</p></div><StatusBadge status={run.status} /></div><div className="mt-4 grid grid-cols-2 gap-3 border-t pt-4 text-xs text-slate-500"><p className="flex items-center gap-2"><CalendarDays className="h-3.5 w-3.5" />{formatDate(run.date)}</p><p>Handover: <strong className="text-ink">{titleCase(run.handoverStatus)}</strong></p><p>Vehicle: <strong className="text-ink">{run.vehicle?.registrationNumber ?? "None"}</strong></p><p className="font-bold text-brand-700">Open parcel list →</p></div></Link>)}</div> : <div className="mt-4"><EmptyState title="No active runs assigned" description="Your branch dispatcher will assign a run and complete handover before delivery actions become available." /></div>}</section>
      {recent.length > 0 && <section id="completed-runs" className="mt-8 scroll-mt-32"><h2 className="flex items-center gap-2 text-lg font-black"><PackageCheck className="h-5 w-5 text-brand-600" />Recently completed</h2><div className="card mt-4 divide-y">{recent.map((run) => <Link href={`/rider/runs/${run._id}`} key={run._id} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-slate-50"><div><p className="font-mono text-xs font-black">{run.runNumber}</p><p className="mt-1 text-xs text-slate-500">{run.branch.code} · {formatDate(run.date)}</p></div><StatusBadge status={run.status} /></Link>)}</div></section>}
    </div>
  );
}
