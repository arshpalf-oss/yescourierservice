import type { Metadata } from "next";
import Link from "next/link";
import { FileDown, FileText, Printer } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { listDeliveryRuns } from "@/lib/domain/operations-query";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { serialize } from "@/lib/serialize";
import { DELIVERY_RUN_STATUSES } from "@/types/domain";
import { formatDate, titleCase } from "@/lib/utils";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delivery Run Sheets" };
export default async function DrsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = { code: raw.code || undefined, status: raw.status || undefined, id: raw.id || undefined, page: Number(raw.page ?? 1), limit: 25 };
  const [result, branchDocs] = await Promise.all([listDeliveryRuns(actor, input), listAccessibleBranches(actor)]);
  const data = serialize(result); const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return <div><PageHeading eyebrow="Delivery documentation" title="Blank & populated DRS" description="Print blank delivery stationery or generate a populated Delivery Run Sheet from current authorized run records. PDFs are generated on demand and do not alter delivery status." actions={<Link href="/admin/delivery" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold">Open delivery runs</Link>} />
    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[380px_1fr]"><section className="card overflow-hidden"><div className="border-b bg-slate-50 p-5"><Printer className="h-6 w-6 text-accent-600" /><h2 className="mt-3 text-lg font-black">Blank DRS PDF</h2><p className="mt-1 text-xs leading-5 text-slate-500">Choose an authorized branch, date and 1–100 empty rows. The branch is revalidated by the API.</p></div><form action="/api/v1/drs/blank" method="GET" className="grid gap-4 p-5"><label className="text-xs font-bold text-slate-600">Branch<select name="branchId" required defaultValue={actor.activeBranchId ?? branches[0]?._id ?? ""} className="field-input mt-1"><option value="">Select branch…</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</select></label><label className="text-xs font-bold text-slate-600">Delivery date<input name="date" type="date" defaultValue={today} className="field-input mt-1" /></label><label className="text-xs font-bold text-slate-600">Blank rows<input name="rows" type="number" min={1} max={100} defaultValue={25} required className="field-input mt-1" /></label><button className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white hover:bg-accent-700"><FileDown className="mr-2 h-4 w-4" />Generate blank PDF</button><p className="text-[11px] leading-5 text-slate-400">Blank stationery does not create a run or reserve a DRS number.</p></form></section>
      <section><form action="/admin/drs" className="card mb-4 grid gap-3 p-4 sm:grid-cols-3"><input name="code" defaultValue={raw.code} className="field-input" placeholder="Filter run number" aria-label="Filter run number" /><select name="status" defaultValue={raw.status ?? ""} className="field-input" aria-label="Filter run status"><option value="">All statuses</option>{DELIVERY_RUN_STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select><button className="min-h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white">Filter runs</button></form>
        {data.runs.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Run / date</th><th>Branch / rider</th><th>Status</th><th>Documents</th></tr></thead><tbody>{data.runs.map((run) => <tr key={run._id}><td><Link href={`/admin/delivery/${run._id}`} className="font-mono text-xs font-black text-brand-700">{run.runNumber}</Link><p className="mt-1 text-xs text-slate-500">{formatDate(run.date)}</p></td><td><p className="text-xs font-semibold">{run.branch.name} ({run.branch.code})</p><p className="mt-1 text-xs text-slate-500">{run.rider.name}{run.vehicle ? ` · ${run.vehicle.registrationNumber}` : ""}</p></td><td><StatusBadge status={run.status} /><p className="mt-1 text-[11px] text-slate-500">Handover: {titleCase(run.handoverStatus)}</p></td><td><a href={`/api/v1/delivery-runs/${run._id}/drs`} className="inline-flex min-h-10 items-center rounded-lg bg-accent-600 px-3 text-xs font-bold text-white"><FileText className="mr-2 h-4 w-4" />Populated DRS PDF</a></td></tr>)}</tbody></table></div> : <EmptyState title="No delivery runs found" description="Create or adjust filters in Delivery Runs, then return here for a populated PDF. Blank stationery remains available above." />}
        <Pagination basePath="/admin/drs" page={data.page} pages={data.pages} total={data.total} parameters={{ code: raw.code, status: raw.status }} />
      </section></div>
    <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">Populated PDFs include collection amounts only for finance-authorized users or the assigned rider. A printed or handwritten DRS is not proof of delivery; outcomes must be entered and reconciled in YCS.</p>
  </div>;
}
