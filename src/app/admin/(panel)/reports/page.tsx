import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { runReport, type ReportRow } from "@/lib/domain/reports";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { reportQuerySchema } from "@/lib/validation/schemas";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate, formatMoney, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reports, CSV & PDF" };
const reports = [
  { id: "shipment-volume", label: "Shipment volume", description: "Bookings, route, status, receiver location and weight." },
  { id: "ageing", label: "Shipment ageing", description: "Active shipments ordered by oldest booking and overdue days." },
  { id: "delivery-performance", label: "Delivery performance", description: "Database-aggregated outcomes and success rate by branch." },
  { id: "failed-reasons", label: "Failed delivery reasons", description: "Attempt counts grouped by reason and outcome." },
  { id: "returns", label: "Returns", description: "Return-to-origin status, route, reason and approval requirement." },
  { id: "throughput", label: "Manifest throughput", description: "Expected versus scanned parcels and discrepancy counts." },
  { id: "rider-performance", label: "Rider performance", description: "Assigned, delivered, failed and returned items by rider and branch." },
  { id: "manifest-discrepancies", label: "Manifest discrepancies", description: "One row per recorded manifest discrepancy." },
  { id: "credit-outstanding", label: "Credit outstanding", description: "Customer credit and COD limits and outstanding balances.", financial: true },
  { id: "revenue", label: "Revenue", description: "Daily bookings, booking revenue, COD and price overrides.", financial: true },
  { id: "price-overrides", label: "Price overrides", description: "Calculated versus overridden booking charges and reasons.", financial: true },
  { id: "invoice-status", label: "Invoice status", description: "Invoice totals, payments, balances and due dates.", financial: true },
  { id: "audit", label: "Audit report", description: "Administrative activity with before/after values.", audit: true },
] as const;
const moneyColumns = new Set(["amount", "codAmount", "revenue", "cod", "total", "amountPaid", "balance", "creditLimit", "outstandingBalance", "codLimit", "codOutstanding", "calculatedTotal", "overrideAmount"]);
const dateColumns = new Set(["bookingDate", "expectedDeliveryDate", "createdAt", "dispatchTime", "receiptTime", "issueDate", "dueDate", "timestamp"]);
function cell(column: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (moneyColumns.has(column) && Number.isFinite(Number(value))) return formatMoney(Number(value));
  if (dateColumns.has(column)) { const date = new Date(String(value)); if (!Number.isNaN(date.getTime())) return formatDate(date, true); }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const canFinancial = hasPermission(actor, PERMISSIONS.reportsFinancial); const canAudit = hasPermission(actor, PERMISSIONS.auditView);
  const allowed = reports.filter((report) => (!("financial" in report) || !report.financial || canFinancial) && (!("audit" in report) || !report.audit || canAudit));
  const selected = allowed.find((report) => report.id === raw.report) ?? allowed[0]!;
  const today = new Date().toISOString().slice(0, 10); const defaultFrom = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const input = reportQuerySchema.parse({ report: selected.id, from: raw.from || defaultFrom, to: raw.to || today,
    branchId: raw.branchId || undefined, customerId: raw.customerId || undefined, city: raw.city || undefined, state: raw.state || undefined,
    serviceType: raw.serviceType || undefined, routeId: raw.routeId || undefined, riderId: raw.riderId || undefined,
    page: raw.page || 1, limit: raw.limit || 50, format: "json" });
  const [data, branches] = await Promise.all([runReport(input, actor), listAccessibleBranches(actor)]);
  const csvParams = new URLSearchParams({ report: input.report, from: input.from!, to: input.to!, format: "csv" });
  (["branchId", "customerId", "city", "state", "serviceType", "routeId", "riderId"] as const).forEach((key) => { if (input[key]) csvParams.set(key, input[key]!); });
  const pdfParams = new URLSearchParams(csvParams); pdfParams.set("format", "pdf");
  const parameters = Object.fromEntries(["report", "from", "to", "branchId", "customerId", "city", "state", "serviceType", "routeId", "riderId", "limit"].map((key) => [key, raw[key] ?? (key === "report" ? input.report : key === "from" ? input.from : key === "to" ? input.to : key === "limit" ? String(input.limit) : undefined)]));
  return <div><PageHeading eyebrow="Operational intelligence" title="Reports, CSV & PDF" description="Scoped, server-rendered report pages with database aggregation for summaries and bounded detail queries. Dates use the Asia/Kolkata reporting day." actions={<><Link href={`/api/v1/reports/${input.report}?${csvParams.toString()}`} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent-600 px-4 text-sm font-bold text-white hover:bg-accent-700"><Download className="h-4 w-4" />Export CSV</Link><Link href={`/api/v1/reports/${input.report}?${pdfParams.toString()}`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-white px-4 text-sm font-bold"><Download className="h-4 w-4" />Export PDF</Link></>} />
    <div className="mt-6 flex gap-2 overflow-x-auto pb-2">{allowed.map((report) => <Link key={report.id} href={`/admin/reports?report=${report.id}&from=${input.from}&to=${input.to}`} className={`whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold ${report.id === input.report ? "bg-accent-600 text-white transition-all duration-200 hover:bg-accent-700" : "border bg-white text-slate-600"}`}>{report.label}</Link>)}</div>
    <form action="/admin/reports" className="card mb-5 mt-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4"><input type="hidden" name="report" value={input.report} /><label className="text-xs font-bold text-slate-600">From<input name="from" type="date" required defaultValue={input.from} className="field-input mt-1" /></label><label className="text-xs font-bold text-slate-600">To<input name="to" type="date" required defaultValue={input.to} className="field-input mt-1" /></label><label className="text-xs font-bold text-slate-600">Branch<select name="branchId" defaultValue={input.branchId ?? ""} className="field-input mt-1"><option value="">All authorized branches</option>{branches.map((branch) => <option key={String(branch._id)} value={String(branch._id)}>{branch.code} · {branch.name}</option>)}</select></label><label className="text-xs font-bold text-slate-600">Rows per page<select name="limit" defaultValue={String(input.limit)} className="field-input mt-1">{[25, 50, 100, 200].map((limit) => <option key={limit} value={limit}>{limit}</option>)}</select></label><label className="text-xs font-bold text-slate-600">Receiver city<input name="city" defaultValue={input.city} maxLength={100} className="field-input mt-1" /></label><label className="text-xs font-bold text-slate-600">Receiver state<input name="state" defaultValue={input.state} maxLength={100} className="field-input mt-1" /></label><label className="text-xs font-bold text-slate-600">Service type<input name="serviceType" defaultValue={input.serviceType} maxLength={50} className="field-input mt-1" /></label><div className="flex items-end gap-2"><button className="min-h-11 flex-1 rounded-xl bg-ink px-4 text-sm font-bold text-white">Run report</button><Link href={`/admin/reports?report=${input.report}`} className="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-bold">Reset</Link></div></form>
    <section className="card overflow-hidden"><div className="flex flex-col gap-2 border-b bg-slate-50 p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-black">{selected.label}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{selected.description}</p></div><p className="text-[11px] text-slate-400">Generated {formatDate(data.generatedAt, true)}</p></div>{data.rows.length ? <div className="table-wrap rounded-none border-0 shadow-none"><table className="data-table"><thead><tr>{data.columns.map((column) => <th key={column}>{titleCase(column)}</th>)}</tr></thead><tbody>{data.rows.map((row: ReportRow, index) => <tr key={String(row.awb ?? row._id ?? row.invoiceNumber ?? row.manifestNumber ?? row.returnNumber ?? row.correlationId ?? index)}>{data.columns.map((column) => <td key={column} className="max-w-72 break-words text-xs">{cell(column, row[column])}</td>)}</tr>)}</tbody></table></div> : <EmptyState title="No report rows found" description="Try a wider date range or remove a filter. No records matched this authorized report scope." />}</section>
    <Pagination basePath="/admin/reports" page={data.page ?? input.page} pages={data.pages ?? 1} total={data.total ?? data.rows.length} parameters={parameters} /><p className="mt-3 text-xs leading-5 text-slate-400">JSON pages are bounded by the selected row limit. CSV and PDF exports include at most 5,000 rows; narrow the date or branch filters for larger datasets. Financial columns and reports require their separate financial permission.</p>
  </div>;
}
