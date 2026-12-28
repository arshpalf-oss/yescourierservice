import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, Plus, ShieldCheck } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { listThirdPartyConsents } from "@/lib/domain/consent-eway";
import { listShipments } from "@/lib/domain/shipments";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate } from "@/lib/utils";
import { PageHeading, FilterForm, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Third-Party Consent" };
type ConsentRow = { _id: string; consentNumber: string; status: string; storedStatus?: string; customerName: string; customerMobile: string; providerName: string; purpose: string; scope: string; branch?: { name?: string; code?: string }; shipment?: { awbNumber?: string }; grantedByName?: string; grantedAt?: string; expiresAt?: string; witnessName?: string; witnessMobile?: string; relationshipToCustomer?: string; revocationReason?: string; history?: { action: string; at: string; reason?: string }[] };
export default async function ConsentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ id: raw.id || undefined, q: raw.q, status: raw.status, branchId: raw.branchId || undefined, page: raw.page, limit: 25 });
  const canManage = hasPermission(actor, PERMISSIONS.consentManage);
  const [result, branchDocs] = await Promise.all([listThirdPartyConsents(actor, input), listAccessibleBranches(actor)]);
  const shipmentResult = canManage && hasPermission(actor, PERMISSIONS.shipmentView) ? await listShipments(actor, { page: 1, limit: 100, format: "json" }) : null;
  const data = serialize(result); const rows = data.records as unknown as ConsentRow[];
  const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const shipments = serialize(shipmentResult?.shipments ?? []);
  const nowIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16);
  const fields: AdminField[] = [
    { name: "branchId", label: "Branch", type: "select", required: true, defaultValue: actor.activeBranchId ?? branches[0]?._id, options: branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` })) },
    { name: "shipmentId", label: "Linked shipment (optional)", type: "select", options: shipments.map((shipment: { _id: string; awbNumber: string }) => ({ value: shipment._id, label: shipment.awbNumber })) },
    { name: "customerName", label: "Customer name", required: true }, { name: "customerMobile", label: "Customer mobile", required: true }, { name: "providerName", label: "Third-party provider", required: true },
    { name: "status", label: "Save as", type: "select", required: true, defaultValue: "draft", options: [{ value: "draft", label: "Draft — not yet granted" }, { value: "active", label: "Active — grant recorded now" }] },
    { name: "purpose", label: "Purpose", type: "textarea", required: true }, { name: "scope", label: "Exact data / action scope", type: "textarea", required: true },
    { name: "grantedByName", label: "Granter name (required for active)", }, { name: "grantedAt", label: "Granted at IST (required for active)", type: "datetime-local", defaultValue: nowIst }, { name: "expiresAt", label: "Expiry IST (optional)", type: "datetime-local" },
    { name: "witnessName", label: "Witness name (optional)" }, { name: "witnessMobile", label: "Witness mobile (optional)" }, { name: "relationshipToCustomer", label: "Granter relationship to customer" },
    { name: "reason", label: "Recording / audit note", type: "textarea" },
  ];
  return <div><PageHeading eyebrow="Privacy & authorization" title="Third-Party Consent" description="Record the exact provider, purpose and data/action scope. Drafts are not consent; activation requires granter identity and time. Revocation and expiry remain visible in history." actions={canManage ? <Link href="/admin/consents?new=1" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white"><Plus className="mr-2 h-4 w-4" />New consent</Link> : undefined} />
    <div className="mt-5 flex gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-xs leading-5 text-blue-900"><ShieldCheck className="h-5 w-5 shrink-0" /><p>No digital signature, SMS, WhatsApp or external identity verification is claimed. Staff must record the real-world grant accurately and retain any source document through the authorized document workflow.</p></div>
    <FilterForm action="/admin/consents" query={raw.q} status={raw.status} statuses={["draft", "active", "expired", "revoked"]} placeholder="Search consent, customer, mobile or provider" extra={<><input type="hidden" name="id" value={raw.id ?? ""} /><select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input md:max-w-52" aria-label="Filter branch"><option value="">All authorized branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code}</option>)}</select></>} />
    {rows.length ? <div className="space-y-4">{rows.map((consent) => <article key={consent._id} className="card p-5"><div className="grid gap-5 xl:grid-cols-[1.2fr_1fr_auto]"><div><div className="flex flex-wrap items-center gap-3"><ClipboardCheck className="h-5 w-5 text-accent-600" /><Link href={`/admin/consents?id=${consent._id}`} className="font-mono text-sm font-black text-brand-700">{consent.consentNumber}</Link><StatusBadge status={consent.status} /></div><p className="mt-3 font-semibold">{consent.customerName} · {consent.customerMobile}</p><p className="mt-1 text-sm text-slate-600">Provider: <strong>{consent.providerName}</strong> · {consent.branch?.name} ({consent.branch?.code})</p><p className="mt-1 text-xs text-slate-500">Shipment: {consent.shipment?.awbNumber ?? "Not linked"} · {consent.history?.length ?? 0} history events</p></div><div className="text-xs"><p className="font-bold">Purpose</p><p className="mt-1 leading-5 text-slate-600">{consent.purpose}</p><p className="mt-3 font-bold">Authorized scope</p><p className="mt-1 leading-5 text-slate-600">{consent.scope}</p><p className="mt-3 text-slate-500">Granted by: {consent.grantedByName || "—"} · {formatDate(consent.grantedAt, true)}</p><p className="mt-1 text-slate-500">Expires: {formatDate(consent.expiresAt, true)}</p>{consent.witnessName && <p className="mt-1 text-slate-500">Witness: {consent.witnessName} · {consent.witnessMobile} · {consent.relationshipToCustomer}</p>}{consent.revocationReason && <p className="mt-2 rounded-lg bg-red-50 p-2 text-red-800">Revoked: {consent.revocationReason}</p>}</div><div className="min-w-64 space-y-4">{canManage && consent.status === "draft" && <AdminMutationForm title="Activate draft consent" endpoint={`/api/v1/third-party-consents/${consent._id}/activate`} fields={[{ name: "grantedByName", label: "Granter name", required: true }, { name: "grantedAt", label: "Granted at (IST)", type: "datetime-local", required: true, defaultValue: nowIst }, { name: "expiresAt", label: "Expiry (IST)", type: "datetime-local" }, { name: "reason", label: "Activation / audit note", type: "textarea", required: true }]} submitLabel="Record grant and activate" successMessage="Consent activated" idempotent />}{canManage && consent.status === "active" && <AdminMutationForm title="Revoke consent" endpoint={`/api/v1/third-party-consents/${consent._id}/revoke`} fields={[{ name: "reason", label: "Revocation reason", type: "textarea", required: true }]} submitLabel="Revoke consent" successMessage="Consent revoked; history retained" idempotent />}{!canManage || !["draft", "active"].includes(consent.status) ? <p className="text-xs text-slate-500">{canManage ? "No further action is available for this effective status." : "Read-only access"}</p> : null}</div></div></article>)}</div> : <EmptyState title="No consent records found" description="Adjust the filters or record a new draft. Draft records never count as active consent." />}
    <Pagination basePath="/admin/consents" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ id: raw.id, status: raw.status, branchId: raw.branchId }} />
    {canManage && <div id="new"><AdminMutationForm title="Create third-party consent" description="For active consent, granter name and grant time are mandatory. For a draft, complete activation only after the actual grant occurs." endpoint="/api/v1/third-party-consents" fields={fields} submitLabel="Save consent record" successMessage="Consent record saved" defaultOpen={raw.new === "1"} idempotent /></div>}
  </div>;
}
