import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Clock3, Download, PackageSearch, Route, Truck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { listShipments } from "@/lib/domain/shipments";
import { dashboardData } from "@/lib/domain/reports";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { shipmentListSchema } from "@/lib/validation/schemas";
import { canViewCustomerFinance } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { SHIPMENT_STATUSES } from "@/types/domain";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { ShipmentRegisterTable } from "@/components/admin/shipment-register-table";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pending Consignments" };
const ACTIVE_STATUSES = SHIPMENT_STATUSES.filter((status) => !["delivered", "returned_to_sender", "cancelled"].includes(status));
export default async function PendingConsignmentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = shipmentListSchema.parse({ q: raw.q, awb: raw.awb, pending: true, status: raw.status || undefined, branchId: raw.branchId || undefined, ageing: raw.ageing || undefined, serviceType: raw.serviceType, city: raw.city, pinCode: raw.pinCode || undefined, from: raw.from || undefined, to: raw.to || undefined, page: raw.page, limit: 25, format: "json" });
  const [result, dashboard, branchDocs] = await Promise.all([listShipments(actor, input), dashboardData(actor), listAccessibleBranches(actor, undefined, true)]);
  if (dashboard.scope === "rider") redirect("/rider/dashboard");
  const data = serialize(result); const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const financial = canViewCustomerFinance(actor);
  const csvParams = new URLSearchParams(); Object.entries(raw).forEach(([key, value]) => { if (value && !["page", "limit", "format"].includes(key)) csvParams.set(key, value); }); csvParams.set("pending", "true"); csvParams.set("format", "csv");
  const parameters = Object.fromEntries(Object.entries(raw).filter(([key]) => !["q", "page", "format"].includes(key)));
  const m = dashboard.metrics;
  return <div><PageHeading eyebrow="Operations action queue" title="Pending consignments" description="Every non-terminal shipment in your authorized scope, with ageing, promised-date, custody and exception filters. Opening an AWB takes you to its permitted actions and full history." actions={<a href={`/api/v1/shipments?${csvParams}`} className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold"><Download className="mr-2 h-4 w-4" />Export filtered CSV</a>} />
    <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Pending consignment counts">{[
      { label: "All active", value: m.totalActive, icon: PackageSearch, href: "/admin/pending-consignments" },
      { label: "Out for delivery", value: m.outForDelivery, icon: Truck, href: "/admin/pending-consignments?status=out_for_delivery" },
      { label: "Failed delivery", value: m.failed, icon: AlertTriangle, href: "/admin/pending-consignments?status=delivery_attempt_failed" },
      { label: "Held at branch", value: m.held, icon: Clock3, href: "/admin/pending-consignments?status=held_at_branch" },
      { label: "Overdue", value: m.overdue, icon: Clock3, href: "/admin/pending-consignments?ageing=overdue" },
      { label: "Return in progress", value: m.returns, icon: Route, href: "/admin/returns" },
    ].map((item) => <Link key={item.label} href={item.href} className="rounded-2xl border bg-white p-4 shadow-sm transition hover:border-accent-400"><item.icon className="h-5 w-5 text-accent-600" /><p className="mt-3 text-2xl font-black">{item.value}</p><p className="text-xs font-semibold leading-5 text-slate-500">{item.label}</p></Link>)}</section>
    <form action="/admin/pending-consignments" className="card mb-5 mt-6 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-xs font-bold text-slate-600 sm:col-span-2">Search pending stock<input name="q" defaultValue={raw.q} className="field-input mt-1" placeholder="AWB, receiver, sender, mobile or customer" /></label>
      <label className="text-xs font-bold text-slate-600">Status<select name="status" defaultValue={raw.status ?? ""} className="field-input mt-1"><option value="">All active statuses</option>{ACTIVE_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Ageing<select name="ageing" defaultValue={raw.ageing ?? ""} className="field-input mt-1"><option value="">Any age</option><option value="overdue">Past expected delivery</option><option value="0-2">0–2 days</option><option value="3-7">3–7 days</option><option value="8-plus">8+ days</option></select></label>
      <label className="text-xs font-bold text-slate-600">Current / route branch<select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input mt-1"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Service<input name="serviceType" defaultValue={raw.serviceType} className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Destination city<input name="city" defaultValue={raw.city} className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Destination PIN<input name="pinCode" defaultValue={raw.pinCode} inputMode="numeric" pattern="[0-9]{6}" className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Booked from<input name="from" type="date" defaultValue={raw.from} className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Booked to<input name="to" type="date" defaultValue={raw.to} className="field-input mt-1" /></label>
      <div className="flex items-end gap-2 sm:col-span-2"><button className="min-h-11 flex-1 rounded-xl bg-accent-600 px-5 text-sm font-bold text-white">Apply filters</button><Link href="/admin/pending-consignments" className="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-bold">Clear</Link></div>
    </form>
    <p className="mb-3 text-sm text-slate-500">{data.total} pending consignment{data.total === 1 ? "" : "s"} match these filters.</p>
    {data.shipments.length ? <ShipmentRegisterTable shipments={data.shipments} financial={financial} showAge /> : <EmptyState title="No pending consignments match" description="The queue is clear for these filters, or no active stock exists in your authorized scope." />}
    <Pagination basePath="/admin/pending-consignments" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={parameters} />
  </div>;
}
