import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { EmptyState } from "@/components/shared/data-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { LOCATION_CAPABILITIES } from "@/types/domain";
import { formatDate, titleCase } from "@/lib/utils";

export interface LocationRow {
  _id: string; name: string; code: string; locationType: "branch" | "hub"; address: string; city: string; state: string; pinCode: string;
  contactPhone: string; contactEmail?: string; operatingHours: string; active: boolean; capabilities: string[]; archivedAt?: string;
  region?: { _id: string; name: string; code: string } | null; createdAt: string;
}
export interface RegionRow { _id: string; name: string; code: string; states: string[]; active: boolean; managerIds?: { _id: string; name: string; email: string }[]; }

const capabilityOptions = LOCATION_CAPABILITIES.map((value) => ({ value, label: titleCase(value) }));

export function LocationDirectory({ rows, type, regions, canManage }: { rows: LocationRow[]; type: "branch" | "hub"; regions: RegionRow[]; canManage: boolean }) {
  const label = type === "hub" ? "hub" : "branch";
  const createFields: AdminField[] = [
    { name: "locationType", label: "Type", type: "hidden", defaultValue: type },
    { name: "name", label: "Location name", required: true, defaultValue: "" }, { name: "code", label: "Unique code", required: true, placeholder: type === "hub" ? "HUB-MATHURA" : "BR-MATHURA" },
    { name: "regionId", label: "Region", type: "select", required: true, options: regions.map((region) => ({ value: region._id, label: `${region.code} · ${region.name}` })) },
    { name: "address", label: "Street address", required: true, className: "sm:col-span-2" }, { name: "city", label: "City", required: true }, { name: "state", label: "State", required: true }, { name: "pinCode", label: "PIN code", required: true, placeholder: "281001" },
    { name: "contactPhone", label: "Contact phone", required: true }, { name: "contactEmail", label: "Contact email", type: "email" }, { name: "operatingHours", label: "Operating hours", required: true, defaultValue: "09:00–18:00, Monday–Saturday", className: "sm:col-span-2" },
    { name: "capabilities", label: "Location capabilities", type: "checkbox-group", required: true, options: capabilityOptions, defaultValue: type === "hub" ? ["sorting_hub", "transit_hub"] : ["booking_counter", "origin_branch", "delivery_branch"] },
    { name: "active", label: "Active and available for operations", type: "checkbox", defaultValue: true, className: "sm:col-span-2" },
  ];
  return <>{rows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Location</th><th>Region / address</th><th>Contact & hours</th><th>Capabilities</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{rows.map((row) => <tr key={row._id}><td><p className="font-mono text-xs font-black text-brand-700">{row.code}</p><p className="mt-1 text-sm font-bold text-ink">{row.name}</p><p className="mt-1 text-xs capitalize text-slate-400">{row.locationType}</p></td><td className="max-w-64 text-xs"><p className="font-semibold">{row.region?.code ?? "No region"} · {row.region?.name}</p><p className="mt-1 leading-5 text-slate-500">{row.address}<br />{row.city}, {row.state} {row.pinCode}</p></td><td className="max-w-52 text-xs"><p>{row.contactPhone}</p>{row.contactEmail && <p className="mt-1 text-slate-500">{row.contactEmail}</p>}<p className="mt-1 leading-5 text-slate-400">{row.operatingHours}</p></td><td className="max-w-56"><div className="flex flex-wrap gap-1">{row.capabilities.map((capability) => <span key={capability} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">{titleCase(capability)}</span>)}</div></td><td><StatusBadge status={row.archivedAt ? "archived" : row.active ? "active" : "inactive"} /><p className="mt-2 whitespace-nowrap text-[11px] text-slate-400">Added {formatDate(row.createdAt)}</p></td>{canManage && <td className="min-w-44"><div className="space-y-3"><AdminMutationForm title="Edit location" endpoint={`/api/v1/admin/branches/${row._id}`} method="PATCH" submitLabel="Save location" fields={[{ name: "name", label: "Name", required: true, defaultValue: row.name }, { name: "code", label: "Code", required: true, defaultValue: row.code }, { name: "capabilities", label: "Capabilities", type: "checkbox-group", options: capabilityOptions, defaultValue: row.capabilities }, { name: "active", label: "Active", type: "checkbox", defaultValue: row.active }, { name: "reason", label: "Audit reason", type: "textarea", required: true, className: "sm:col-span-2" }]} /><AdminMutationForm title="Archive location" endpoint={`/api/v1/admin/branches/${row._id}`} method="DELETE" submitLabel="Archive location" successMessage="Location archived" fields={[{ name: "reason", label: "Archive reason", type: "textarea", required: true, hint: "Archiving is blocked while active shipments or manifests remain." }]} /></div></td>}</tr>)}</tbody></table></div> : <EmptyState title={`No ${label} locations found`} description="Try a different filter or add a location with the network management form below." />}{canManage && <AdminMutationForm title={`Add ${label}`} description={`Create an authorized ${label} in an active region. Staff assignments can be managed from Users.`} endpoint="/api/v1/admin/branches" submitLabel={`Create ${label}`} successMessage={`${titleCase(label)} created`} fields={createFields} />}</>;
}
