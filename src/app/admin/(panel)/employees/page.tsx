import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { listEmployees } from "@/lib/domain/masters";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate, titleCase } from "@/lib/utils";
import { PageHeading, FilterForm, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Employees" };
export default async function EmployeesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, branchId: raw.branchId || undefined, page: raw.page, limit: 25 });
  const [result, branchDocs] = await Promise.all([listEmployees(actor, input), listAccessibleBranches(actor)]);
  const data = serialize(result); const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const canManage = hasPermission(actor, PERMISSIONS.masterManage);
  const fields: AdminField[] = [
    { name: "employeeCode", label: "Employee code", required: true }, { name: "name", label: "Full name", required: true },
    { name: "mobile", label: "Mobile number", required: true }, { name: "email", label: "Email (optional)", type: "email" },
    { name: "designation", label: "Designation", required: true }, { name: "department", label: "Department (optional)" }, { name: "employmentType", label: "Employment type", type: "select", required: true, defaultValue: "permanent", options: ["permanent", "contract", "temporary", "partner"].map((value) => ({ value, label: titleCase(value) })) },
    { name: "address", label: "Residential address (optional)", type: "textarea" }, { name: "emergencyContactName", label: "Emergency contact name (optional)" },
    { name: "emergencyContactMobile", label: "Emergency contact mobile (optional)" },
    { name: "branchId", label: "Home branch", type: "select", required: true, options: branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` })) },
    { name: "joiningDate", label: "Joining date", type: "date" }, { name: "exitDate", label: "Exit date (if applicable)", type: "date" },
    { name: "notes", label: "Employment notes", type: "textarea" }, { name: "reason", label: "Audit reason", type: "textarea", required: true },
  ];
  return <div><PageHeading eyebrow="People master" title="Employees" description="Branch-scoped employee records with contact details visible only to authorized managers. Archive preserves employment and audit history." />
    <FilterForm action="/admin/employees" query={raw.q} status={raw.status} statuses={["active", "archived"]} placeholder="Search name, code, designation or mobile" extra={<select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input md:max-w-56" aria-label="Filter branch"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name}</option>)}</select>} />
    {data.records.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Employee</th><th>Branch</th><th>Employment</th><th>Contact</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{data.records.map((employee) => <tr key={employee._id}><td><p className="font-mono text-xs font-black text-brand-700">{employee.employeeCode}</p><p className="mt-1 font-semibold">{employee.name}</p><p className="text-xs text-slate-500">{employee.designation}{employee.department ? ` · ${employee.department}` : ""}</p></td><td><p className="text-sm font-semibold">{employee.branch?.name ?? "—"}</p><p className="text-xs text-slate-500">{employee.branch?.code} · {employee.branch?.city}</p></td><td><p className="text-sm">{titleCase(employee.employmentType)}</p><p className="mt-1 text-xs text-slate-500">Joined {formatDate(employee.joiningDate)}{employee.exitDate ? ` · Exit ${formatDate(employee.exitDate)}` : ""}</p></td><td className="text-xs">{employee.mobile ? <><p>{employee.mobile}</p><p className="mt-1 text-slate-500">{employee.email || "No email recorded"}</p>{employee.emergencyContactName && <p className="mt-1 text-slate-500">Emergency: {employee.emergencyContactName} · {employee.emergencyContactMobile}</p>}{employee.address && <p className="mt-1 max-w-52 leading-5 text-slate-500">{employee.address}</p>}</> : <span className="text-slate-400">Restricted by permission</span>}</td><td><StatusBadge status={employee.archivedAt ? "archived" : employee.active ? "active" : "inactive"} /></td>{canManage && <td><AdminMutationForm title="Archive employee" endpoint={`/api/v1/admin/employees/${employee._id}/archive`} fields={[{ name: "reason", label: "Archive reason", type: "textarea", required: true }]} submitLabel="Archive employee" successMessage="Employee archived; history retained" /></td>}</tr>)}</tbody></table></div> : <EmptyState title="No employees found" description="Adjust the filters or create an employee record in an authorized branch." />}
    <Pagination basePath="/admin/employees" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ status: raw.status, branchId: raw.branchId }} />
    {canManage && <AdminMutationForm title="Create employee" description="Creating a record does not create a login or grant system permissions. User administration remains separate." endpoint="/api/v1/admin/employees" fields={fields} submitLabel="Create employee" successMessage="Employee created" idempotent />}
  </div>;
}
