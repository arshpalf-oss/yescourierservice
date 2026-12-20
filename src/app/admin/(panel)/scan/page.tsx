import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { listAccessibleBranches, listAssignableRiders } from "@/lib/domain/queries";
import { ScanWorkbench } from "@/components/admin/scan-workbench";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Scan Workbench" };
export default async function ScanPage({ searchParams }: { searchParams: Promise<{ awb?: string }> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const { awb = "" } = await searchParams;
  const [branchDocs, riderDocs] = await Promise.all([listAccessibleBranches(actor), listAssignableRiders(actor)]);
  const branches = branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, locationType: branch.locationType }));
  const riders = riderDocs.map((rider) => ({ _id: String(rider._id), name: rider.name, email: rider.email, branchIds: rider.branchIds.map(String) }));
  const permissions = { shipment: hasPermission(actor, PERMISSIONS.scanShipment), bag: hasPermission(actor, PERMISSIONS.scanBag), manifest: hasPermission(actor, PERMISSIONS.scanManifest), bagManage: hasPermission(actor, PERMISSIONS.bagManage), manifestManage: hasPermission(actor, PERMISSIONS.manifestManage), dispatch: hasPermission(actor, PERMISSIONS.manifestDispatch), receive: hasPermission(actor, PERMISSIONS.manifestReceive), reconcile: hasPermission(actor, PERMISSIONS.manifestReconcile), handover: hasPermission(actor, PERMISSIONS.deliveryHandover), override: hasPermission(actor, PERMISSIONS.manifestOverride), shipmentOverride: hasPermission(actor, PERMISSIONS.shipmentOverride) };
  return <div><div className="mb-7"><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Chain of custody</p><h1 className="admin-title mt-1">Scan workbench</h1><p className="admin-subtitle">Camera-ready and manual scanning with server-enforced state transitions, branch scope and duplicate protection.</p></div><ScanWorkbench {...serialize({ branches, riders, permissions, initialAwb: /^[a-zA-Z0-9-]{0,50}$/.test(awb) ? awb.toUpperCase() : "" })} /></div>;
}
