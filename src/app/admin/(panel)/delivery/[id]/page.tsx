import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, MapPin, Phone, Truck, UserRound } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { getDeliveryRun } from "@/lib/domain/operations-query";
import { deliveryOptions } from "@/lib/domain/delivery-options";
import { getSettings } from "@/lib/domain/settings";
import { canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { NotFoundError } from "@/lib/domain/errors";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DeliveryRunActions } from "@/components/admin/delivery-run-actions";
import { formatDate, formatMoney, titleCase } from "@/lib/utils";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delivery Run Detail" };

export default async function DeliveryRunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor(crypto.randomUUID());
  let data: Awaited<ReturnType<typeof getDeliveryRun>>;
  try { data = serialize(await getDeliveryRun(id, actor)); } catch (error) { if (error instanceof NotFoundError) notFound(); throw error; }
  const { run, items, itemTotal } = data;
  const canManage = hasPermission(actor, PERMISSIONS.deliveryManage);
  const canHandover = hasPermission(actor, PERMISSIONS.deliveryHandover);
  const [options, settings] = await Promise.all([
    canManage && ["draft", "assigned"].includes(run.status) ? deliveryOptions(actor, run.branch._id) : Promise.resolve(null),
    getSettings(),
  ]);
  const actionProps = {
    id: run._id, status: run.status, canManage, canHandover,
    canOverride: settings.delivery.overrideRoles.includes(actor.role), canViewFinance: canViewCustomerFinance(actor),
    items: items.map((item) => ({ _id: item._id, shipmentId: item.shipment?._id ?? "", awbNumber: item.awbNumber, status: item.status })),
    eligibleShipments: options?.shipments ?? [],
  };
  return (
    <div className="mx-auto max-w-[1500px]">
      <Link href="/admin/delivery" className="text-xs font-bold text-brand-700">← All delivery runs</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3"><h1 className="font-mono text-2xl font-black sm:text-3xl">{run.runNumber}</h1><StatusBadge status={run.status} /></div>
      <p className="admin-subtitle">Created {formatDate(run.createdAt, true)} · Last updated {formatDate(run.updatedAt, true)}</p>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1fr_410px]">
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Run assignment</CardTitle></CardHeader><CardContent><div className="grid gap-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="flex items-center gap-2 text-xs text-slate-400"><MapPin className="h-3.5 w-3.5" />Destination branch</p><p className="mt-2 font-bold">{run.branch.name} ({run.branch.code})</p><p className="text-slate-500">{run.branch.city}</p></div>
            <div><p className="flex items-center gap-2 text-xs text-slate-400"><CalendarDays className="h-3.5 w-3.5" />Run date</p><p className="mt-2 font-bold">{formatDate(run.date)}</p><p className="text-slate-500">Handover {titleCase(run.handoverStatus)}</p></div>
            <div><p className="flex items-center gap-2 text-xs text-slate-400"><UserRound className="h-3.5 w-3.5" />Rider</p><p className="mt-2 font-bold">{run.rider.name}</p>{run.rider.phone && <a href={`tel:${run.rider.phone.replace(/[^+\d]/g, "")}`} className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand-700"><Phone className="h-3 w-3" />{run.rider.phone}</a>}</div>
            <div><p className="flex items-center gap-2 text-xs text-slate-400"><Truck className="h-3.5 w-3.5" />Vehicle / completion</p><p className="mt-2 font-bold">{run.vehicle?.registrationNumber ?? "No vehicle"}</p><p className="text-slate-500">{titleCase(run.completionStatus)}</p></div>
          </div>{run.cancelledReason && <p className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-900"><strong>Cancellation reason:</strong> {run.cancelledReason}</p>}</CardContent></Card>

          <Card><CardHeader><CardTitle>Parcel custody & outcomes</CardTitle></CardHeader><CardContent className="p-0">
            {itemTotal > items.length && <p className="border-b border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">Showing the first {items.length} of {itemTotal} items. Narrow the run size or use the API for the complete reconciliation export.</p>}
            {items.length ? <div className="divide-y">{items.map((item) => <div key={item._id} className="grid gap-4 p-5 lg:grid-cols-[1fr_1fr_auto] lg:items-start">
              <div><Link href={`/admin/shipments/${item.awbNumber}`} className="font-mono text-sm font-black text-brand-700">{item.awbNumber}</Link><p className="mt-2 text-xs text-slate-500">{item.shipment?.receiverSnapshot.name ?? "Shipment unavailable"}{item.shipment ? ` · ${item.shipment.receiverSnapshot.city}` : ""}</p>{item.shipment?.parcelDetails.specialInstructions && <p className="mt-2 rounded-lg bg-blue-50 p-2 text-xs leading-5 text-blue-900">{item.shipment.parcelDetails.specialInstructions}</p>}</div>
              <div className="text-xs leading-5 text-slate-500"><p>Shipment: <strong className="text-ink">{titleCase(item.shipment?.currentStatus ?? "unavailable")}</strong></p><p>Run item: <strong className="text-ink">{titleCase(item.status)}</strong></p>{item.shipment && !item.shipment.payment && <p className="font-bold text-slate-500">Collection values restricted by finance permission</p>}{item.shipment && Number(item.shipment.payment?.collectionDue ?? 0) > 0 && <p className="font-bold text-amber-800">Collection due {formatMoney(item.shipment.payment?.collectionDue)}</p>}<p>Handover {formatDate(item.handoverAt, true)} · Completed {formatDate(item.completedAt ?? item.returnedAt, true)}</p>{item.notes && <p className="mt-1 rounded-lg bg-slate-50 p-2 text-slate-700">{item.notes}</p>}</div>
              <StatusBadge status={item.status} />
            </div>)}</div> : <EmptyState title="No parcels assigned" description="Use the assignment panel to add eligible destination parcels before handover." />}
          </CardContent></Card>
        </div>
        <aside><Card className="xl:sticky xl:top-24"><CardHeader><CardTitle>Staff run actions</CardTitle></CardHeader><CardContent><DeliveryRunActions {...serialize(actionProps)} /></CardContent></Card></aside>
      </div>
    </div>
  );
}
