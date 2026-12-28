import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowRight, BookOpenCheck, Boxes, CircleDollarSign, Clock3, PackageCheck, PackageSearch, Route, ScanLine, Truck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { dashboardData } from "@/lib/domain/reports";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate, formatMoney, titleCase } from "@/lib/utils";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { PageHeading } from "@/components/admin/admin-page";

export const dynamic = "force-dynamic";
export default async function AdminDashboardPage() {
  const actor = await requirePageActor(crypto.randomUUID());
  const data = await dashboardData(actor);
  if (data.scope === "rider") redirect("/rider/dashboard");
  const m = data.metrics;
  const dashboards = [
    { title: "Booking dashboard", description: "New bookings, shipment register and counter workflow.", value: m.todayBookings, unit: "bookings today", href: "/admin/bookings", icon: BookOpenCheck, color: "bg-blue-50 text-blue-700", show: true },
    { title: "Pending consignments", description: "Active, held and ageing parcels requiring operational review.", value: m.totalActive, unit: "active consignments", href: "/admin/pending-consignments", icon: PackageSearch, color: "bg-amber-50 text-amber-700", show: true },
    { title: "Dispatch & line-haul", description: "Manifests, inward stock, transit and discrepancy queues.", value: m.inTransit, unit: "shipments in transit", href: "/admin/dispatch", icon: Truck, color: "bg-cyan-50 text-cyan-700", show: hasPermission(actor, PERMISSIONS.manifestView) },
    { title: "Delivery dashboard", description: "Out-for-delivery, successful, failed and return queues.", value: m.outForDelivery, unit: "out for delivery", href: "/admin/delivery", icon: Route, color: "bg-violet-50 text-violet-700", show: hasPermission(actor, PERMISSIONS.deliveryView) },
  ];
  const metrics = [
    { label: "Active shipments", value: m.totalActive, href: "/admin/pending-consignments", icon: PackageSearch },
    { label: "Delivered today", value: m.deliveredToday, href: "/admin/shipments?status=delivered", icon: PackageCheck },
    { label: "Failed delivery queue", value: m.failed, href: "/admin/shipments?status=delivery_attempt_failed", icon: AlertTriangle },
    { label: "Held at branches", value: m.held, href: "/admin/shipments?status=held_at_branch", icon: Clock3 },
    { label: "Return-to-origin", value: m.returns, href: "/admin/returns", icon: Route },
    { label: "Overdue / ageing", value: m.overdue, href: "/admin/reports?report=ageing", icon: Clock3 },
    { label: "Open exceptions", value: m.openExceptions, href: "/admin/exceptions", icon: AlertTriangle },
    { label: "Manifest discrepancies", value: m.manifestDiscrepancies, href: "/admin/reports?report=manifest-discrepancies", icon: Boxes },
  ];
  return <div>
    <PageHeading eyebrow={data.scope === "branch" ? "Branch operations" : "Network operations"} title={`Good to see you, ${actor.name.split(" ")[0]}.`} description="Live operational counts for your assigned and active location scope. Select a dashboard to work its queue; no count is hard-coded demo data." actions={<>{hasPermission(actor, PERMISSIONS.scanShipment) && <Link href="/admin/scan" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white hover:bg-accent-700"><ScanLine className="mr-2 h-4 w-4" />Scan parcels</Link>}{hasPermission(actor, PERMISSIONS.bookingCreate) && <Link href="/admin/bookings/new" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold">New booking<ArrowRight className="ml-2 h-4 w-4" /></Link>}</>} />

    <section className="mt-7" aria-labelledby="operations-dashboards"><div className="mb-4 flex items-end justify-between"><div><h2 id="operations-dashboards" className="text-xl font-black">Operations dashboards</h2><p className="mt-1 text-sm text-slate-500">Four live work queues, scoped on the server.</p></div></div><div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">{dashboards.filter((item) => item.show).map((item) => <Link href={item.href} key={item.title} className="card interactive-card group p-5"><div className="flex items-start justify-between"><span className={`rounded-xl p-3 ${item.color}`}><item.icon className="h-6 w-6" /></span><ArrowRight className="h-5 w-5 text-slate-300 transition group-hover:translate-x-1 group-hover:text-accent-600" /></div><p className="mt-5 text-3xl font-black tracking-tight">{item.value}</p><p className="text-xs font-semibold text-slate-500">{item.unit}</p><h3 className="mt-4 font-black text-ink">{item.title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{item.description}</p></Link>)}</div></section>

    <section className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Operational exceptions and totals">{metrics.map((metric) => <Link href={metric.href} key={metric.label} className="rounded-2xl border bg-white p-4 shadow-sm transition hover:border-accent-400"><metric.icon className="h-5 w-5 text-slate-400" /><p className="mt-3 text-2xl font-black">{metric.value}</p><p className="mt-1 text-xs font-semibold leading-5 text-slate-500">{metric.label}</p></Link>)}</section>

    {data.canViewFinancials && <section className="mt-5 grid gap-4 sm:grid-cols-3"><Link href="/admin/accounting" className="card flex items-center gap-4 border-amber-200 bg-amber-50/60 p-5"><CircleDollarSign className="h-8 w-8 text-amber-700" /><div><p className="text-xs font-bold uppercase tracking-wide text-amber-800">Credit outstanding</p><p className="mt-1 text-2xl font-black text-amber-950">{formatMoney(m.creditOutstanding)}</p></div></Link><Link href="/admin/accounting" className="card flex items-center gap-4 border-amber-200 bg-amber-50/60 p-5"><CircleDollarSign className="h-8 w-8 text-amber-700" /><div><p className="text-xs font-bold uppercase tracking-wide text-amber-800">COD outstanding</p><p className="mt-1 text-2xl font-black text-amber-950">{formatMoney(m.codOutstanding)}</p></div></Link><Link href="/admin/accounting" className="card flex items-center gap-4 border-emerald-200 bg-emerald-50/60 p-5"><CircleDollarSign className="h-8 w-8 text-emerald-700" /><div><p className="text-xs font-bold uppercase tracking-wide text-emerald-800">Revenue today</p><p className="mt-1 text-2xl font-black text-emerald-950">{formatMoney(m.revenueToday)}</p></div></Link></section>}

    {data.branchQueues && <section className="mt-8"><h2 className="text-lg font-black">Branch action queues</h2><p className="text-sm text-slate-500">Work waiting at your active authorized locations right now.</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{(Object.entries(data.branchQueues) as [string, number][]).map(([key, value]) => <Link href={key === "incomingManifests" || key === "outgoingManifests" ? "/admin/manifests" : key === "deliveryRuns" ? "/admin/delivery" : key === "cashTasks" ? "/admin/accounting" : "/admin/scan"} key={key} className="interactive-card rounded-2xl border bg-white p-4 shadow-sm"><p className="text-2xl font-black">{value}</p><p className="mt-1 text-xs font-semibold leading-5 text-slate-500">{titleCase(key)}</p></Link>)}</div></section>}

    <div className="mt-8 grid gap-6 xl:grid-cols-[1.25fr_.75fr]"><Card><CardHeader className="flex items-center justify-between"><CardTitle>Branch performance</CardTitle><Link href="/admin/reports" className="text-xs font-bold text-brand-700">Full reports</Link></CardHeader><CardContent className="p-0">{data.performance.length ? <div className="table-wrap rounded-none border-0 shadow-none"><table className="data-table"><thead><tr><th>Branch</th><th>Code</th><th>Active</th><th>Delivered</th></tr></thead><tbody>{data.performance.map((row) => <tr key={row.code}><td className="font-semibold text-ink">{row.branch}</td><td className="font-mono text-xs">{row.code}</td><td>{row.active}</td><td>{row.delivered}</td></tr>)}</tbody></table></div> : <EmptyState description="Shipment performance will appear after bookings are created in your scope." />}</CardContent></Card>
      <Card><CardHeader><CardTitle>{data.canViewAudit ? "Recent audited activity" : "Operations reminders"}</CardTitle></CardHeader><CardContent className="p-0">{!data.canViewAudit ? <EmptyState title="Audit access is restricted" description="Your role can view operational metrics but not actor-level audit history." /> : data.recentActivity.length ? <ul className="divide-y divide-slate-100">{data.recentActivity.map((log) => <li key={String(log._id)} className="px-5 py-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold">{titleCase(log.action)}</p><p className="mt-1 text-xs text-slate-500">{log.actor.name} · {titleCase(log.actor.role)}</p></div><time className="whitespace-nowrap text-[11px] text-slate-400">{formatDate(log.createdAt, true)}</time></div><p className="mt-2 text-xs text-slate-500">{log.entityType} {log.entityId ? `· ${log.entityId}` : ""}</p></li>)}</ul> : <EmptyState description="No audited activity is available in your scope yet." />}</CardContent></Card></div>
  </div>;
}
