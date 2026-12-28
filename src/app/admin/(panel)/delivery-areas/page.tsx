import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { listDeliveryAreas } from "@/lib/domain/masters";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate } from "@/lib/utils";
import { PageHeading, FilterForm, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delivery Areas" };
export default async function DeliveryAreasPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, branchId: raw.branchId || undefined, page: raw.page, limit: 25 });
  const [result, branchDocs] = await Promise.all([listDeliveryAreas(actor, input), listAccessibleBranches(actor)]);
  const data = serialize(result); const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city })));
  const canManage = hasPermission(actor, PERMISSIONS.masterManage);
  const branchOptions = branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` }));
  const fields: AdminField[] = [
    { name: "areaCode", label: "Area code", required: true }, { name: "name", label: "Area / locality name", required: true },
    { name: "branchId", label: "Serving branch", type: "select", options: branchOptions, required: true }, { name: "pinCode", label: "6-digit PIN code", required: true, placeholder: "281001" },
    { name: "city", label: "City", required: true }, { name: "state", label: "State", required: true },
    { name: "zone", label: "Zone (optional)" }, { name: "serviceTypes", label: "Service types", required: true, defaultValue: "standard", split: ",", hint: "Comma-separated, for example: standard, express" },
    { name: "deliveryDays", label: "Estimated delivery days", type: "number", min: 0, max: 365, defaultValue: 1, required: true },
    { name: "codAvailable", label: "COD available", type: "checkbox" }, { name: "pickupAvailable", label: "Pickup available", type: "checkbox" },
    { name: "remarks", label: "Service restrictions / remarks", type: "textarea" }, { name: "reason", label: "Audit reason", type: "textarea", required: true, hint: "At least 5 characters; stored in the audit history." },
  ];
  return <div><PageHeading eyebrow="Network master" title="Delivery Areas" description="Maintain PIN-code, locality, COD, pickup and delivery-estimate mappings. Archiving preserves history; records are never destructively deleted." />
    <FilterForm action="/admin/delivery-areas" query={raw.q} status={raw.status} statuses={["active", "archived"]} placeholder="Search area, PIN, city or state" extra={<select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input md:max-w-56" aria-label="Filter branch"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</select>} />
    {data.records.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Area</th><th>PIN / location</th><th>Branch</th><th>Service</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{data.records.map((area) => <tr key={area._id}><td><p className="font-mono text-xs font-black text-brand-700">{area.areaCode}</p><p className="mt-1 font-semibold">{area.name}</p></td><td><p className="font-mono text-sm">{area.pinCode}</p><p className="text-xs text-slate-500">{area.city}, {area.state}</p></td><td><p className="text-sm font-semibold">{area.branch?.name ?? "—"}</p><p className="text-xs text-slate-500">{area.branch?.code}</p></td><td className="text-xs"><p>{area.deliveryDays} delivery day{area.deliveryDays === 1 ? "" : "s"}{area.zone ? ` · ${area.zone}` : ""}</p><p className="mt-1 text-slate-500">{area.serviceTypes?.join(", ") || "standard"}</p><p className="mt-1 text-slate-500">COD: {area.codAvailable ? "Yes" : "No"} · Pickup: {area.pickupAvailable ? "Yes" : "No"}</p>{area.remarks && <p className="mt-1 max-w-52 text-slate-500">{area.remarks}</p>}</td><td><StatusBadge status={area.archivedAt ? "archived" : area.active ? "active" : "inactive"} /><p className="mt-1 text-[11px] text-slate-400">{formatDate(area.createdAt)}</p></td>{canManage && <td><AdminMutationForm title="Archive area" endpoint={`/api/v1/admin/delivery-areas/${area._id}/archive`} fields={[{ name: "reason", label: "Archive reason", type: "textarea", required: true }]} submitLabel="Archive area" successMessage="Delivery area archived" /></td>}</tr>)}</tbody></table></div> : <EmptyState title="No delivery areas found" description="Adjust the filters or add an active area mapping for an authorized branch." />}
    <Pagination basePath="/admin/delivery-areas" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ status: raw.status, branchId: raw.branchId }} />
    {canManage && <AdminMutationForm title="Create delivery area" description="The server rechecks branch assignment, active status, uniqueness and every field." endpoint="/api/v1/admin/delivery-areas" fields={fields} submitLabel="Create delivery area" successMessage="Delivery area created" idempotent />}
  </div>;
}
