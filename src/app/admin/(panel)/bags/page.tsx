import type { Metadata } from "next";
import Link from "next/link";
import { requirePageActor } from "@/lib/auth/page";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { listBags } from "@/lib/domain/operations-query";
import { listAccessibleBranches, scopeBranchIds, anyBranchScope } from "@/lib/domain/queries";
import { getSettings } from "@/lib/domain/settings";
import { Branch, Route } from "@/models/core";
import { operationListSchema } from "@/lib/validation/schemas";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { BagForm } from "@/components/admin/bag-form";
import { formatDate } from "@/lib/utils";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bags & Containers" };
export default async function BagsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = operationListSchema.parse({ code: raw.code || undefined, status: raw.status || undefined, id: raw.id || undefined, page: raw.page ?? 1, limit: 50 });
  const [result, branchDocs, settings] = await Promise.all([listBags(actor, input), listAccessibleBranches(actor), getSettings()]);
  const data = serialize(result); const canManage = hasPermission(actor, PERMISSIONS.bagManage);
  const ids = await scopeBranchIds(actor); const accessibleIds = new Set(branchDocs.map((branch) => String(branch._id)));
  const routeDocs = await Route.find({ active: true, archivedAt: { $exists: false }, ...anyBranchScope(ids, ["origin"]) }).select("origin destination code").lean();
  const routes = routeDocs.filter((route) => accessibleIds.has(String(route.origin))).map((route) => ({ _id: String(route._id), origin: String(route.origin), destination: String(route.destination), code: route.code }));
  const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, locationType: branch.locationType })));
  // Destinations may be outside the actor's management scope; resolve their public labels separately.
  const destinationIds = [...new Set(routes.map((route) => route.destination))]; const destinations = await Branch.find({ _id: { $in: destinationIds }, active: true }).select("name code city locationType").lean();
  const allBranches = [...branches, ...serialize(destinations.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, locationType: branch.locationType })))].filter((branch, index, array) => array.findIndex((item) => item._id === branch._id) === index);
  return <div><div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Line-haul preparation</p><h1 className="admin-title mt-1">Bags & containers</h1><p className="admin-subtitle">Configurable grouping with unique labels, direct-route validation and reconciled sealing.</p></div><Link href="/admin/scan" className="text-sm font-bold text-brand-700">Open scan workbench →</Link></div><div className="mt-6 grid gap-6 xl:grid-cols-[1fr_420px]"><section><form className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row" action="/admin/bags"><input name="code" defaultValue={raw.code} placeholder="Filter bag code" className="field-input" aria-label="Filter bag code" />{raw.status && <input type="hidden" name="status" value={raw.status} />}<button className="min-h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white">Filter</button>{(raw.code || raw.status) && <Link href="/admin/bags" className="min-h-11 rounded-xl border px-4 py-3 text-center text-sm font-bold">Clear</Link>}</form>{data.bags.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Code / type</th><th>Route</th><th>Parcels</th><th>Status</th><th>Created</th><th /></tr></thead><tbody>{data.bags.map((bag) => <tr key={bag._id}><td><Link href={`/admin/bags/${bag._id}`} className="font-mono text-xs font-black text-brand-700">{bag.code}</Link><p className="mt-1 text-xs uppercase text-slate-400">{bag.type}{bag.customType ? ` · ${bag.customType}` : ""}</p></td><td className="text-xs">{bag.origin?.code} → {bag.destination?.code}<p className="mt-1 text-slate-400">{bag.origin?.city} → {bag.destination?.city}</p></td><td className="font-bold">{bag.shipmentCount}</td><td><StatusBadge status={bag.status} />{bag.activeManifest && <p className="mt-1 text-xs text-slate-400">{bag.activeManifest.manifestNumber}</p>}</td><td className="whitespace-nowrap text-xs">{formatDate(bag.createdAt, true)}</td><td><Link href={`/admin/bags/${bag._id}`} className="text-xs font-bold text-brand-700">Open →</Link></td></tr>)}</tbody></table></div> : <EmptyState title="No bags found" description="Create an open bag on an active direct route, then add sorted parcels from its detail screen." />}</section>{canManage && <aside><h2 className="mb-3 text-lg font-black">Create a bag</h2><BagForm {...serialize({ branches: allBranches, routes, customTypes: settings.operations.customBagTypes })} /></aside>}</div></div>;
}
