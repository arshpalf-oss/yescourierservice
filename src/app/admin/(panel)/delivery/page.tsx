import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Route } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { listDeliveryRuns } from "@/lib/domain/operations-query";
import { dashboardData } from "@/lib/domain/reports";
import { deliveryOptions } from "@/lib/domain/delivery-options";
import { getSettings } from "@/lib/domain/settings";
import { operationListSchema } from "@/lib/validation/schemas";
import { DELIVERY_RUN_STATUSES } from "@/types/domain";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { DeliveryRunForm } from "@/components/admin/delivery-run-form";
import { formatDate } from "@/lib/utils";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delivery Runs" };

function todayInIndia() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export default async function DeliveryRunsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID());
  const raw = await searchParams;
  const input = operationListSchema.parse({ id: raw.id, code: raw.code, status: raw.status, page: raw.page ?? 1, limit: 50 });
  const canManage = hasPermission(actor, PERMISSIONS.deliveryManage);
  const [result, options, settings, dashboard] = await Promise.all([
    listDeliveryRuns(actor, input), canManage ? deliveryOptions(actor) : Promise.resolve(null), canManage ? getSettings() : Promise.resolve(null),
    hasPermission(actor, PERMISSIONS.dashboard) ? dashboardData(actor) : Promise.resolve(null),
  ]);
  const data = serialize(result);
  const metrics = dashboard ? (dashboard.scope === "rider" ? [
    { label: "Assigned runs", value: dashboard.metrics.assignedRuns, href: "/rider/dashboard" },
    { label: "Pending items", value: dashboard.metrics.pending, href: "/rider/dashboard" },
    { label: "Delivered items", value: dashboard.metrics.delivered, href: "/rider/dashboard" },
    { label: "Failed / returned", value: dashboard.metrics.failed + dashboard.metrics.returned, href: "/rider/dashboard" },
  ] : [
    { label: "Out for delivery", value: dashboard.metrics.outForDelivery, href: "/admin/pending-consignments?status=out_for_delivery" },
    { label: "Delivered today", value: dashboard.metrics.deliveredToday, href: "/admin/shipments?status=delivered" },
    { label: "Failed delivery queue", value: dashboard.metrics.failed, href: "/admin/pending-consignments?status=delivery_attempt_failed" },
    { label: "Return in progress", value: dashboard.metrics.returns, href: "/admin/returns" },
  ]) : [];
  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Last-mile custody</p><h1 className="admin-title mt-1">Delivery dashboard</h1><p className="admin-subtitle">Live scoped totals, destination parcels, rider handover, and reconciliation for every delivered or returned item.</p></div><Link href="/admin/scan" className="text-sm font-bold text-brand-700">Open scan workbench →</Link></div>
      {metrics.length > 0 && <section aria-label="Live delivery totals" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{metrics.map((metric) => <Link key={metric.label} href={metric.href} className="rounded-2xl border bg-white p-4 shadow-sm transition hover:border-accent-400"><Route className="h-5 w-5 text-violet-700" /><p className="mt-3 text-2xl font-black">{metric.value}</p><p className="mt-1 text-xs font-semibold leading-5 text-slate-500">{metric.label}</p></Link>)}</section>}
      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_460px]">
        <section>
          <form className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row" action="/admin/delivery">
            <input name="code" defaultValue={raw.code} placeholder="Filter run number" className="field-input" aria-label="Filter run number" />
            <select name="status" defaultValue={raw.status ?? ""} className="field-input sm:max-w-52" aria-label="Filter run status"><option value="">All statuses</option>{DELIVERY_RUN_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select>
            <button className="min-h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white">Filter</button>
            {(raw.code || raw.status || raw.id) && <Link href="/admin/delivery" className="min-h-11 rounded-xl border px-4 py-3 text-center text-sm font-bold">Clear</Link>}
          </form>
          {data.runs.length ? <div className="space-y-4">{data.runs.map((run) => <Link href={`/admin/delivery/${run._id}`} key={run._id} className="card block p-5 transition hover:border-brand-400">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-sm font-black text-brand-700">{run.runNumber}</p><p className="mt-2 text-sm font-semibold">{run.branch.code} · {run.branch.name}</p><p className="mt-1 text-xs text-slate-400">{formatDate(run.date)} · Rider {run.rider.name}{run.vehicle ? ` · ${run.vehicle.registrationNumber}` : ""}</p></div><StatusBadge status={run.status} /></div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-xs text-slate-500"><span>Handover: <strong className="text-ink">{run.handoverStatus}</strong></span><span>Completion: <strong className="text-ink">{run.completionStatus}</strong></span><span className="ml-auto font-bold text-brand-700">Open run →</span></div>
          </Link>)}</div> : <EmptyState title="No delivery runs found" description="Create a run at an authorized destination branch, assign eligible parcels, and complete physical rider handover." />}
          <p className="mt-4 text-xs text-slate-400">Page {data.page} of {Math.max(1, data.pages)} · {data.total} run{data.total === 1 ? "" : "s"}</p>
        </section>
        {canManage && options && settings ? <aside><h2 className="mb-3 flex items-center gap-2 text-lg font-black"><Plus className="h-5 w-5 text-brand-600" />Create delivery run</h2><DeliveryRunForm {...serialize({ ...options, defaultDate: todayInIndia(), maxDeliveryAttempts: settings.delivery.maxDeliveryAttempts, canOverride: settings.delivery.overrideRoles.includes(actor.role), canViewFinance: canViewCustomerFinance(actor) })} /></aside> : <aside className="card h-fit p-5 text-sm leading-6 text-slate-500"><Route className="mb-3 h-6 w-6 text-brand-600" />You have read-only delivery access. Run creation and handover require additional permissions.</aside>}
      </div>
    </div>
  );
}
