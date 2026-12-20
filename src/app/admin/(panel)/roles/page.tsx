import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { listRoleDefinitions } from "@/lib/domain/access-admin";
import { assertPermission, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from "@/lib/permissions";
import { ROLE_LABELS, type Role } from "@/types/domain";
import { serialize } from "@/lib/serialize";
import { AdminMutationForm } from "@/components/admin/admin-mutation-form";
import { PageHeading } from "@/components/admin/admin-page";
import { StatusBadge } from "@/components/shared/status-badge";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Roles & Permissions" };
type RoleRow = { key: Role; name: string; description: string; permissions: string[]; active: boolean; system: boolean };

export default async function RolesPage() {
  const actor = await requirePageActor(crypto.randomUUID()); assertPermission(actor, PERMISSIONS.roleManage);
  const roles = serialize(await listRoleDefinitions()) as unknown as RoleRow[];
  const allPermissions = Object.values(PERMISSIONS).map((value) => ({ value, label: value }));
  return <div><PageHeading eyebrow="Access administration" title="Roles & permissions" description="Review the effective permission contract for each system role. Changes apply to subsequent actor resolution and are written to the audit log." /><div className="mt-6 grid items-start gap-5 xl:grid-cols-2">{roles.map((role) => <article key={role.key} className="card overflow-hidden"><div className="flex items-start justify-between gap-4 border-b bg-slate-50 p-5"><div><p className="font-mono text-[11px] font-black uppercase text-brand-700">{role.key}</p><h2 className="mt-1 text-lg font-black">{role.name}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{ROLE_LABELS[role.key]}</p></div><StatusBadge status={role.active ? "active" : "inactive"} /></div><div className="p-5"><p className="text-sm leading-6 text-slate-600">{role.description || "No role description has been provided."}</p><div className="mt-4 flex flex-wrap gap-1.5">{role.permissions.map((permission) => <span key={permission} className="rounded-full bg-brand-50 px-2.5 py-1 font-mono text-[10px] font-bold text-brand-800">{permission}</span>)}</div>{role.key === "super_admin" ? <p className="mt-5 rounded-xl bg-amber-50 p-4 text-xs leading-5 text-amber-900">Super Admin retains wildcard access and cannot be restricted through this editor. At least one active Super Admin is always required.</p> : <AdminMutationForm title="Edit role permissions" endpoint="/api/v1/admin/roles" method="PATCH" submitLabel="Save role" fields={[{ name: "role", label: "Role", type: "hidden", defaultValue: role.key }, { name: "name", label: "Display name", required: true, defaultValue: role.name }, { name: "description", label: "Description", type: "textarea", defaultValue: role.description }, { name: "permissions", label: "Permissions", type: "checkbox-group", defaultValue: role.permissions, options: role.key === "auditor" ? allPermissions.filter((permission) => DEFAULT_ROLE_PERMISSIONS.auditor.includes(permission.value)) : allPermissions, hint: role.key === "auditor" ? "Auditor permissions are restricted to the read-only contract." : "Wildcard access is restricted to Super Admin." }, { name: "reason", label: "Audit reason", type: "textarea", required: true }]} />}</div></article>)}</div><p className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs leading-5 text-blue-900">Permission names are shown exactly as enforced by the backend. Removing a permission does not broaden branch, region, shipment-run or finance checks; those scope rules remain independent.</p></div>;
}
