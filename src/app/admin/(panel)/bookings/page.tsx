import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, PackageCheck, PackageSearch, Plus, Search, Truck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { listShipments } from "@/lib/domain/shipments";
import { dashboardData } from "@/lib/domain/reports";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { shipmentListSchema } from "@/lib/validation/schemas";
import { canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { SHIPMENT_STATUSES, PAYMENT_TYPES } from "@/types/domain";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { ShipmentRegisterTable } from "@/components/admin/shipment-register-table";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Booking Dashboard & Search" };
export default async function BookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = shipmentListSchema.parse({ awb: raw.awb, q: raw.q, status: raw.status || undefined, branchId: raw.branchId || undefined, customerId: raw.customerId || undefined, paymentType: raw.paymentType || undefined, serviceType: raw.serviceType, city: raw.city, pinCode: raw.pinCode || undefined, from: raw.from || undefined, to: raw.to || undefined, page: raw.page, limit: 25, format: "json" });
  const [result, dashboard, branchDocs] = await Promise.all([listShipments(actor, input), dashboardData(actor), listAccessibleBranches(actor, undefined, true)]);
  if (dashboard.scope === "rider") redirect("/rider/dashboard");
  const data = serialize(result); const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const financial = canViewCustomerFinance(actor);
  const csvParams = new URLSearchParams(); Object.entries(raw).forEach(([key, value]) => { if (value && !["page", "limit", "format"].includes(key)) csvParams.set(key, value); }); csvParams.set("format", "csv");
  const parameters = Object.fromEntries(Object.entries(raw).filter(([key]) => !["q", "page", "format"].includes(key)));
  return <div><PageHeading eyebrow="Counter operations" title="Booking dashboard & search" description="Search the authoritative shipment register by AWB, customer, sender, receiver, mobile, route, service, payment and booking date. Exports repeat the same server-side authorization and filters." actions={<>{hasPermission(actor, PERMISSIONS.bookingCreate) && <Link href="/admin/bookings/new" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white"><Plus className="mr-2 h-4 w-4" />New booking</Link>}<a href={`/api/v1/shipments?${csvParams}`} className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold"><Download className="mr-2 h-4 w-4" />Export CSV</a></>} />
    <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Booking totals">{[
      { label: "Bookings today", value: dashboard.metrics.todayBookings, icon: PackageCheck, href: "/admin/bookings" },
      { label: "Active consignments", value: dashboard.metrics.totalActive, icon: PackageSearch, href: "/admin/pending-consignments" },
      { label: "In transit", value: dashboard.metrics.inTransit, icon: Truck, href: "/admin/dispatch" },
      { label: "Delivered today", value: dashboard.metrics.deliveredToday, icon: PackageCheck, href: "/admin/bookings?status=delivered" },
    ].map((item) => <Link key={item.label} href={item.href} className="rounded-2xl border bg-white p-4 shadow-sm transition hover:border-accent-400"><item.icon className="h-5 w-5 text-accent-600" /><p className="mt-3 text-2xl font-black">{item.value}</p><p className="text-xs font-semibold text-slate-500">{item.label}</p></Link>)}</section>

    <form action="/admin/bookings" className="card mb-5 mt-6 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Booking search filters">
      <label className="text-xs font-bold text-slate-600 sm:col-span-2">AWB or keyword<input name="q" defaultValue={raw.q} className="field-input mt-1" placeholder="AWB, customer, sender, receiver or mobile" /></label>
      <label className="text-xs font-bold text-slate-600">Exact/prefix AWB<input name="awb" defaultValue={raw.awb} className="field-input mt-1 font-mono" placeholder="YCS-2026-…" /></label>
      <label className="text-xs font-bold text-slate-600">Status<select name="status" defaultValue={raw.status ?? ""} className="field-input mt-1"><option value="">All statuses</option>{SHIPMENT_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Branch<select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input mt-1"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Service type<input name="serviceType" defaultValue={raw.serviceType} className="field-input mt-1" placeholder="standard" /></label>
      <label className="text-xs font-bold text-slate-600">Payment type<select name="paymentType" defaultValue={raw.paymentType ?? ""} className="field-input mt-1"><option value="">All payment types</option>{PAYMENT_TYPES.map((type) => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Destination city<input name="city" defaultValue={raw.city} className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Destination PIN<input name="pinCode" defaultValue={raw.pinCode} inputMode="numeric" pattern="[0-9]{6}" className="field-input mt-1" placeholder="6 digits" /></label>
      <label className="text-xs font-bold text-slate-600">Booked from<input name="from" type="date" defaultValue={raw.from} className="field-input mt-1" /></label>
      <label className="text-xs font-bold text-slate-600">Booked to<input name="to" type="date" defaultValue={raw.to} className="field-input mt-1" /></label>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-2"><button className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-accent-600 px-5 text-sm font-bold text-white"><Search className="mr-2 h-4 w-4" />Search bookings</button><Link href="/admin/bookings" className="inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-bold">Clear</Link></div>
    </form>
    <div className="mb-3 flex items-center justify-between"><p className="text-sm text-slate-500">{data.total} matching booking{data.total === 1 ? "" : "s"} in your authorized scope.</p>{data.truncated && <p className="text-xs font-semibold text-amber-700">Export capped at 5,000 rows; narrow the filters.</p>}</div>
    {data.shipments.length ? <ShipmentRegisterTable shipments={data.shipments} financial={financial} /> : <EmptyState title="No bookings match" description="Adjust the search filters or create a new counter booking. No records outside your assigned scope are searched." />}
    <Pagination basePath="/admin/bookings" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={parameters} />
  </div>;
}
