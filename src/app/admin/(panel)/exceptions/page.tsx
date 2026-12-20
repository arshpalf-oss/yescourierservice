import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { listExceptions } from "@/lib/domain/operations-query";
import { operationListSchema } from "@/lib/validation/schemas";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Exceptions" };
const severityClass: Record<string, string> = { low: "bg-slate-100 text-slate-700", medium: "bg-blue-100 text-blue-800", high: "bg-amber-100 text-amber-900", critical: "bg-red-100 text-red-800" };

export default async function ExceptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = operationListSchema.parse({ id: raw.id, code: raw.code, awb: raw.awb, status: raw.status, page: raw.page ?? 1, limit: 50 });
  const data = await listExceptions(actor, input);
  return <div><div><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Investigation & resolution</p><h1 className="admin-title mt-1">Exception cases</h1><p className="admin-subtitle">Unknown scans, damage, loss, count mismatches, and delivery investigations with scoped ownership and resolution history.</p></div><form className="card mb-5 mt-6 flex flex-col gap-3 p-4 lg:flex-row" action="/admin/exceptions"><input name="code" defaultValue={raw.code} placeholder="Case number" className="field-input" aria-label="Filter case number" /><input name="awb" defaultValue={raw.awb} placeholder="AWB number" className="field-input" aria-label="Filter AWB" /><select name="status" defaultValue={raw.status ?? ""} className="field-input lg:max-w-56" aria-label="Filter case status"><option value="">All statuses</option>{["open", "in_progress", "resolved", "closed"].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select><button className="min-h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white">Filter</button>{(raw.code || raw.awb || raw.status) && <Link href="/admin/exceptions" className="min-h-11 rounded-xl border px-4 py-3 text-center text-sm font-bold">Clear</Link>}</form>{data.exceptions.length ? <div className="space-y-4">{data.exceptions.map((record) => <Link href={`/admin/exceptions/${record._id}`} key={record._id} className="card block p-5 transition hover:border-brand-400"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><p className="font-mono text-sm font-black text-brand-700">{record.caseNumber}</p><span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${severityClass[record.severity] ?? severityClass.medium}`}>{record.severity}</span></div><p className="mt-2 flex items-center gap-2 text-sm font-bold"><AlertTriangle className="h-4 w-4 text-amber-500" />{titleCase(record.type)}</p><p className="mt-1 text-xs text-slate-400">{record.branch?.code ?? (record.regionId ? "Regional case" : "No location")} · {record.shipment?.awbNumber ?? record.awbNumber ?? "No AWB"} · Owner {record.owner?.name ?? "Unassigned"}</p></div><StatusBadge status={record.status} /></div><p className="mt-4 line-clamp-2 border-t pt-4 text-sm leading-6 text-slate-600">{record.notes}</p><p className="mt-3 text-xs text-slate-400">Opened {formatDate(record.createdAt, true)}</p></Link>)}</div> : <EmptyState title="No exception cases found" description="Operational scans and reconciliation services create cases automatically when intervention is required." />}<p className="mt-4 text-xs text-slate-400">Page {data.page} of {Math.max(1, data.pages)} · {data.total} case{data.total === 1 ? "" : "s"}</p></div>;
}
