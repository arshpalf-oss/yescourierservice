import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Truck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { listLoadIntimations } from "@/lib/domain/load-household";
import { listManifests } from "@/lib/domain/operations-query";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate, titleCase } from "@/lib/utils";
import { PageHeading, FilterForm, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Load Intimation" };
type LoadRow = { _id: string; intimationNumber: string; status: string; origin?: { name?: string; code?: string }; destination?: { name?: string; code?: string }; manifest?: { manifestNumber?: string }; vehicleRegistration?: string; vehicleType?: string; transporterName?: string; lrNumber?: string; lrDate?: string; sealNumber?: string; driverName?: string; driverPhone?: string; expectedDeparture?: string; expectedArrival?: string; actualDeparture?: string; actualArrival?: string; notes?: string; history?: { status: string; at: string; note?: string }[] };
const transitions: Record<string, string[]> = { draft: ["submitted", "shared", "cancelled"], submitted: ["acknowledged", "shared", "departed", "cancelled"], acknowledged: ["departed", "closed"], shared: ["departed", "cancelled"], departed: ["arrived", "closed"], arrived: ["closed"], closed: [], cancelled: [] };
export default async function LoadIntimationPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ id: raw.id || undefined, q: raw.q, status: raw.status, branchId: raw.branchId || undefined, page: raw.page, limit: 25 });
  const canManage = hasPermission(actor, PERMISSIONS.loadIntimationManage);
  const [result, branchDocs] = await Promise.all([listLoadIntimations(actor, input), listAccessibleBranches(actor)]);
  const manifestResult = canManage && hasPermission(actor, PERMISSIONS.manifestView) ? await listManifests(actor, { page: 1, limit: 100 }) : null;
  const data = serialize(result); const rows = data.records as unknown as LoadRow[];
  const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const manifests = serialize(manifestResult?.manifests ?? []);
  const branchOptions = branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` }));
  const fields: AdminField[] = [
    { name: "originBranchId", label: "Origin branch", type: "select", required: true, defaultValue: actor.activeBranchId ?? branches[0]?._id, options: branchOptions },
    { name: "destinationBranchId", label: "Destination branch", type: "select", required: true, options: branchOptions },
    { name: "manifestId", label: "Linked manifest (optional)", type: "select", options: manifests.map((manifest: { _id: string; manifestNumber: string; origin?: { code?: string }; destination?: { code?: string } }) => ({ value: manifest._id, label: `${manifest.manifestNumber} · ${manifest.origin?.code ?? "—"} → ${manifest.destination?.code ?? "—"}` })) },
    { name: "vehicleRegistration", label: "Vehicle registration" }, { name: "vehicleType", label: "Vehicle type" }, { name: "transporterName", label: "Transporter name" },
    { name: "lrNumber", label: "LR / consignment note number" }, { name: "lrDate", label: "LR date", type: "date" }, { name: "sealNumber", label: "Seal number" },
    { name: "driverName", label: "Driver name" }, { name: "driverPhone", label: "Driver mobile" },
    { name: "expectedDeparture", label: "Expected departure (IST)", type: "datetime-local" }, { name: "expectedArrival", label: "Expected arrival (IST)", type: "datetime-local" },
    { name: "notes", label: "Operational notes", type: "textarea" }, { name: "reason", label: "Creation / audit note", type: "textarea" },
  ];
  return <div><PageHeading eyebrow="Line-haul coordination" title="Load Intimation" description="Share vehicle and load details, record departure at origin and arrival at destination, and preserve every status change. Legacy submitted/acknowledged/closed records remain supported." actions={canManage ? <Link href="/admin/load-intimation?new=1" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white"><Plus className="mr-2 h-4 w-4" />New intimation</Link> : undefined} />
    <FilterForm action="/admin/load-intimation" query={raw.q} status={raw.status} statuses={["draft", "submitted", "acknowledged", "shared", "departed", "arrived", "closed", "cancelled"]} placeholder="Search intimation, vehicle, LR or driver" extra={<><input type="hidden" name="id" value={raw.id ?? ""} /><select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input md:max-w-52" aria-label="Filter branch"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code}</option>)}</select></>} />
    {rows.length ? <div className="space-y-4">{rows.map((load) => {
      const allowed = transitions[load.status] ?? []; const statusFields: AdminField[] = [{ name: "status", label: "New status", type: "select", required: true, defaultValue: allowed[0], options: allowed.map((value) => ({ value, label: titleCase(value) })) }];
      if (allowed.includes("departed")) statusFields.push({ name: "actualDeparture", label: "Actual departure (IST; defaults to now)", type: "datetime-local" });
      if (allowed.includes("arrived")) statusFields.push({ name: "actualArrival", label: "Actual arrival (IST; defaults to now)", type: "datetime-local" });
      statusFields.push({ name: "reason", label: "Status reason / audit note", type: "textarea", required: true });
      return <article key={load._id} className="card p-5"><div className="grid gap-5 xl:grid-cols-[1fr_1.4fr_auto]"><div><div className="flex flex-wrap items-center gap-3"><Truck className="h-5 w-5 text-accent-600" /><Link href={`/admin/load-intimation?id=${load._id}`} className="font-mono text-sm font-black text-brand-700">{load.intimationNumber}</Link><StatusBadge status={load.status} /></div><p className="mt-3 text-sm font-semibold">{load.origin?.name} ({load.origin?.code}) → {load.destination?.name} ({load.destination?.code})</p><p className="mt-1 text-xs text-slate-500">Manifest: {load.manifest?.manifestNumber ?? "Not linked"} · {load.history?.length ?? 0} history events</p>{load.notes && <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">{load.notes}</p>}</div><div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3"><Detail label="Vehicle" value={[load.vehicleRegistration, load.vehicleType].filter(Boolean).join(" · ")} /><Detail label="Transporter" value={load.transporterName} /><Detail label="LR / seal" value={[load.lrNumber, load.sealNumber].filter(Boolean).join(" · ")} /><Detail label="Driver" value={[load.driverName, load.driverPhone].filter(Boolean).join(" · ")} /><Detail label="Expected" value={`${formatDate(load.expectedDeparture, true)} → ${formatDate(load.expectedArrival, true)}`} /><Detail label="Actual" value={`${formatDate(load.actualDeparture, true)} → ${formatDate(load.actualArrival, true)}`} /></div><div className="min-w-56">{canManage && allowed.length > 0 ? <AdminMutationForm title="Update status" endpoint={`/api/v1/load-intimations/${load._id}/status`} method="PATCH" fields={statusFields} submitLabel="Apply transition" successMessage="Load status updated" idempotent /> : <p className="text-xs text-slate-500">No further transition is available.</p>}</div></div></article>;
    })}</div> : <EmptyState title="No load intimations found" description="Adjust the filters or create a draft for an authorized route." />}
    <Pagination basePath="/admin/load-intimation" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ id: raw.id, status: raw.status, branchId: raw.branchId }} />
    {canManage && <div id="new"><AdminMutationForm title="Create load intimation" description="Origin and destination must differ. A linked manifest must match the same route. Date-time values are interpreted as IST." endpoint="/api/v1/load-intimations" fields={fields} submitLabel="Create draft intimation" successMessage="Draft load intimation created" defaultOpen={raw.new === "1"} idempotent /></div>}
  </div>;
}
function Detail({ label, value }: { label: string; value?: string }) { return <div className="rounded-xl bg-slate-50 p-3"><p className="font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 leading-5 text-slate-700">{value || "—"}</p></div>; }
