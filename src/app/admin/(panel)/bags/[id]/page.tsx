import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor } from "@/lib/auth/page";
import { getBag } from "@/lib/domain/operations-query";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { NotFoundError } from "@/lib/domain/errors";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BagActions } from "@/components/admin/bag-actions";
import { EmptyState } from "@/components/shared/data-state";
import { formatDate, titleCase } from "@/lib/utils";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bag Detail" };
export default async function BagDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const actor = await requirePageActor(crypto.randomUUID()); let data: Awaited<ReturnType<typeof getBag>>;
  try { data = serialize(await getBag(id, actor)); } catch (error) { if (error instanceof NotFoundError) notFound(); throw error; }
  const { bag, shipments } = data;
  return <div className="mx-auto max-w-6xl"><Link href="/admin/bags" className="text-xs font-bold text-brand-700">← All bags</Link><div className="mt-3 flex flex-wrap items-center gap-3"><h1 className="font-mono text-3xl font-black">{bag.code}</h1><StatusBadge status={bag.status} /></div><p className="admin-subtitle">{titleCase(bag.type)}{bag.customType ? ` · ${bag.customType}` : ""} · Created {formatDate(bag.createdAt, true)}</p><div className="mt-7 grid gap-6 lg:grid-cols-[1fr_380px]"><div className="space-y-6"><Card><CardHeader><CardTitle>Route & custody</CardTitle></CardHeader><CardContent className="grid gap-5 text-sm sm:grid-cols-3"><div><p className="text-xs text-slate-400">Origin</p><p className="mt-1 font-bold">{bag.origin.name} ({bag.origin.code})</p><p className="text-slate-500">{bag.origin.city}</p></div><div><p className="text-xs text-slate-400">Destination</p><p className="mt-1 font-bold">{bag.destination.name} ({bag.destination.code})</p><p className="text-slate-500">{bag.destination.city}</p></div><div><p className="text-xs text-slate-400">Active manifest</p><p className="mt-1 font-bold">{bag.activeManifest?.manifestNumber ?? "None"}</p><p className="text-slate-500">{bag.activeManifest?.status ?? "Unassigned"}</p></div><div><p className="text-xs text-slate-400">Declared / actual IDs</p><p className="mt-1 font-bold">{bag.shipmentCount} / {bag.shipmentIds.length}</p></div><div><p className="text-xs text-slate-400">Sealed</p><p className="mt-1 font-semibold">{formatDate(bag.sealedAt, true)}</p></div><div><p className="text-xs text-slate-400">Dispatched</p><p className="mt-1 font-semibold">{formatDate(bag.dispatchedAt, true)}</p></div></CardContent></Card><Card><CardHeader><CardTitle>Contents · {shipments.length} loaded records</CardTitle></CardHeader><CardContent className="p-0">{shipments.length ? <div className="table-wrap rounded-none border-0 shadow-none"><table className="data-table"><thead><tr><th>AWB</th><th>Status</th><th>Current branch</th><th>Destination</th><th>Receiver city</th></tr></thead><tbody>{shipments.map((shipment) => <tr key={shipment._id}><td><Link href={`/admin/shipments/${shipment._id}`} className="font-mono text-xs font-bold text-brand-700">{shipment.awbNumber}</Link></td><td><StatusBadge status={shipment.currentStatus} /></td><td>{shipment.currentBranch?.code}</td><td>{shipment.destinationBranch?.code}</td><td>{shipment.receiverSnapshot.city}</td></tr>)}</tbody></table></div> : <EmptyState description="This bag has no shipment IDs. Add eligible sorted parcels using the action panel." />}</CardContent></Card></div><aside><Card><CardHeader><CardTitle>Bag operations</CardTitle></CardHeader><CardContent>{hasPermission(actor, PERMISSIONS.bagManage) && hasPermission(actor, PERMISSIONS.scanBag) ? <BagActions {...serialize({ bagId: String(bag._id), code: bag.code, originBranchId: String(bag.origin._id), status: bag.status })} /> : <p className="text-sm leading-6 text-slate-500">Your role has read-only access to this bag. Scanning and content changes require bag management permission.</p>}</CardContent></Card></aside></div></div>;
}
