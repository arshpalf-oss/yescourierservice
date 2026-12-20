import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { accessOptions, listUsers } from "@/lib/domain/admin-directory";
import { adminListSchema } from "@/lib/validation/schemas";
import { ROLES, ROLE_LABELS, type Role } from "@/types/domain";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { FilterForm, PageHeading, Pagination } from "@/components/admin/admin-page";
import { EmptyState } from "@/components/shared/data-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Users" };
type UserRow = { _id: string; name: string; email: string; phone?: string; role: Role; active: boolean; lastLoginAt?: string; createdAt: string; branchIds?: { _id: string; code: string; name: string }[]; regionIds?: { _id: string; code: string; name: string }[] };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, role: raw.role, page: raw.page, limit: 25 });
  const [data, options] = await Promise.all([listUsers(actor, input), accessOptions(actor)]);
  const rows = data.rows as unknown as UserRow[];
  const roleOptions = ROLES.filter((role) => actor.role === "super_admin" || !["super_admin", "national_operations"].includes(role)).map((role) => ({ value: role, label: ROLE_LABELS[role] }));
  const branchOptions = options.branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` }));
  const regionOptions = options.regions.map((region) => ({ value: region._id, label: `${region.code} · ${region.name}` }));
  const fields = (user?: UserRow): AdminField[] => [
    { name: "name", label: "Full name", required: true, defaultValue: user?.name }, { name: "email", label: "Email", type: "email", required: true, defaultValue: user?.email },
    { name: "password", label: user ? "New password (optional)" : "Temporary password", type: "password", required: !user, hint: "10–128 characters with uppercase, lowercase and a number. A new password revokes existing sessions." },
    { name: "role", label: "Role", type: "select", required: true, defaultValue: user?.role ?? "branch_manager", options: roleOptions }, { name: "phone", label: "Phone", defaultValue: user?.phone },
    { name: "branchIds", label: "Assigned branches", type: "select", defaultValue: user?.branchIds?.map((branch) => branch._id) ?? [], options: branchOptions, className: "sm:col-span-2", hint: "Required for branch-based roles. Hold Ctrl/Cmd to select multiple." },
    { name: "regionIds", label: "Assigned regions", type: "select", defaultValue: user?.regionIds?.map((region) => region._id) ?? [], options: regionOptions, className: "sm:col-span-2", hint: "Regional Managers require at least one region. Riders cannot be assigned regions." },
    { name: "active", label: "Active account", type: "checkbox", defaultValue: user?.active ?? true },
    ...(user ? [{ name: "reason", label: "Audit reason", type: "textarea" as const, required: true, hint: "Role, status, assignment or password changes revoke sessions where required." }] : []),
  ];
  return <div><PageHeading eyebrow="Access administration" title="Users" description="Create staff accounts, assign least-privilege roles and manage branch or region scope. Password hashes and session tokens are never displayed." /><FilterForm action="/admin/users" query={raw.q} status={raw.status} statuses={["active", "inactive"]} placeholder="Search name, email or phone" extra={<select name="role" defaultValue={raw.role ?? ""} className="field-input md:max-w-56" aria-label="Filter role"><option value="">All roles</option>{roleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select>} />
    {rows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>User</th><th>Role</th><th>Assigned scope</th><th>Status / activity</th><th>Edit account</th></tr></thead><tbody>{rows.map((user) => <tr key={user._id}><td><p className="text-sm font-bold">{user.name}</p><p className="mt-1 text-xs text-slate-500">{user.email}</p>{user.phone && <p className="mt-1 text-xs text-slate-400">{user.phone}</p>}</td><td className="text-xs font-semibold">{ROLE_LABELS[user.role] ?? titleCase(user.role)}</td><td className="max-w-64 text-xs"><p className="leading-5"><strong>Branches:</strong> {user.branchIds?.length ? user.branchIds.map((branch) => branch.code).join(", ") : "None"}</p><p className="mt-1 leading-5"><strong>Regions:</strong> {user.regionIds?.length ? user.regionIds.map((region) => region.code).join(", ") : "None"}</p></td><td><StatusBadge status={user.active ? "active" : "inactive"} /><p className="mt-2 text-[11px] text-slate-400">Last login: {formatDate(user.lastLoginAt, true)}</p><p className="mt-1 text-[11px] text-slate-400">Created {formatDate(user.createdAt)}</p></td><td className="min-w-72"><AdminMutationForm title="Edit user" endpoint={`/api/v1/admin/users/${user._id}`} method="PATCH" submitLabel="Save user" fields={fields(user)} /></td></tr>)}</tbody></table></div> : <EmptyState title="No users found" description="Adjust the filters or create a new staff account below." />}<Pagination basePath="/admin/users" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ status: raw.status, role: raw.role }} />
    <AdminMutationForm title="Create staff user" description="The API validates role-specific scope and hashes the password with bcrypt cost 12. Share the temporary password through a secure channel." endpoint="/api/v1/admin/users" submitLabel="Create user" successMessage="User created" fields={fields()} />
  </div>;
}
