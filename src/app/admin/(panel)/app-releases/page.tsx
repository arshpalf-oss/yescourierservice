import type { Metadata } from "next";
import Link from "next/link";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { listAppReleases } from "@/lib/domain/app-releases";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate, titleCase } from "@/lib/utils";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm } from "@/components/admin/admin-mutation-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "App versions" };
type ReleaseRow = { _id: string; version: string; buildNumber: number; channel: string; minimumVersion: string; releaseNotes: string; downloadUrl?: string; active: boolean; forced: boolean; rolloutPercentage: number; publishedAt: string; createdBy?: { name?: string } };

export default async function AppReleasesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID());
  assertPermission(actor, PERMISSIONS.releaseManage);
  const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, page: raw.page, limit: 25 });
  const result = serialize(await listAppReleases(actor, input));
  const rows = result.records as unknown as ReleaseRow[];
  return <div>
    <PageHeading eyebrow="Controlled distribution metadata" title="App versions" description="Publish semantic-version metadata and staged rollout rules. This screen does not upload binaries, submit to app stores, install native apps, or send push/SMS/WhatsApp messages." actions={<Link href="/admin/app-releases?new=1" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white">New release metadata</Link>} />
    <form action="/admin/app-releases" className="card mb-5 mt-6 flex flex-col gap-3 p-4 sm:flex-row"><input name="q" defaultValue={raw.q} className="field-input" placeholder="Version or release notes" aria-label="Search releases" /><select name="status" defaultValue={raw.status ?? ""} className="field-input sm:max-w-52" aria-label="Release status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button className="min-h-11 rounded-xl bg-ink px-5 text-sm font-bold text-white">Filter</button><Link href="/admin/app-releases" className="inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-bold">Clear</Link></form>
    {rows.length ? <div className="space-y-4">{rows.map((release) => <article key={release._id} className="card p-5"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap items-center gap-3"><h2 className="font-mono text-lg font-black text-brand-700">v{release.version}</h2><StatusBadge status={release.active ? "active" : "inactive"} /><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold">{titleCase(release.channel)}</span>{release.forced && <span className="rounded-full bg-red-50 px-2 py-1 text-xs font-bold text-red-700">Forced</span>}</div><p className="mt-2 text-sm text-slate-600">Build {release.buildNumber} · minimum v{release.minimumVersion} · rollout {release.rolloutPercentage}%</p><p className="mt-1 text-xs text-slate-500">Published {formatDate(release.publishedAt, true)} · by {release.createdBy?.name ?? "Unknown administrator"}</p></div><AdminMutationForm title={release.active ? "Deactivate release" : "Activate release"} endpoint={`/api/v1/app-releases/${release._id}/status`} method="PATCH" fields={[{ name: "status", label: "Status", type: "hidden", defaultValue: release.active ? "inactive" : "active" }, { name: "reason", label: "Audit reason", type: "textarea", required: true }]} submitLabel={release.active ? "Deactivate" : "Activate"} successMessage="Release status updated" /></div><p className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">{release.releaseNotes}</p>{release.downloadUrl && <a href={release.downloadUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-bold text-brand-700">Open externally hosted download →</a>}</article>)}</div> : <EmptyState title="No release metadata found" description="Create a release record or adjust the filters. Clients receive metadata only; native installation remains an external distribution process." />}
    <Pagination basePath="/admin/app-releases" page={result.page} pages={result.pages} total={result.total} query={raw.q} parameters={{ status: raw.status }} />
    <AdminMutationForm title="Publish app release metadata" description="The version check is public and rate-limited. Rollout is deterministic for a supplied rollout ID; without one, only 100% rollouts are eligible. Minimum version and forced flags are advisory metadata until each client enforces them." endpoint="/api/v1/app-releases" defaultOpen={raw.new === "1"} idempotent submitLabel="Publish metadata" successMessage="Release metadata published" fields={[
      { name: "version", label: "Semantic version", required: true, placeholder: "1.2.0" }, { name: "buildNumber", label: "Build number", type: "number", required: true, min: 1, defaultValue: 1 },
      { name: "channel", label: "Channel", type: "select", required: true, defaultValue: "stable", options: [{ value: "stable", label: "Stable" }, { value: "beta", label: "Beta" }] }, { name: "minimumVersion", label: "Minimum supported version", required: true, placeholder: "1.0.0" },
      { name: "rolloutPercentage", label: "Rollout percentage", type: "number", required: true, min: 0, max: 100, defaultValue: 100 }, { name: "forced", label: "Mark update as forced", type: "checkbox", defaultValue: false }, { name: "active", label: "Active immediately", type: "checkbox", defaultValue: true },
      { name: "downloadUrl", label: "HTTPS download URL (optional)", placeholder: "https://…" }, { name: "publishedAt", label: "Publish at (optional)", type: "datetime-local" },
      { name: "releaseNotes", label: "Release notes", type: "textarea", required: true, className: "sm:col-span-2" }, { name: "reason", label: "Audit reason", type: "textarea", required: true, className: "sm:col-span-2" },
    ]} />
  </div>;
}
