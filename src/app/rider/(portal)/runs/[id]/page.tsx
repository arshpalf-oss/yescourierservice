import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, MapPin, Truck } from "lucide-react";
import { requireRiderPageActor } from "@/lib/auth/page";
import { getDeliveryRun } from "@/lib/domain/operations-query";
import { getSettings } from "@/lib/domain/settings";
import { NotFoundError } from "@/lib/domain/errors";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/data-state";
import { RiderShipmentCard } from "@/components/rider/rider-shipment-card";
import { formatDate, titleCase } from "@/lib/utils";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assigned Run" };

export default async function RiderRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRiderPageActor(crypto.randomUUID());
  let data: Awaited<ReturnType<typeof getDeliveryRun>>;
  try { data = serialize(await getDeliveryRun(id, actor)); } catch (error) { if (error instanceof NotFoundError) notFound(); throw error; }
  const settings = await getSettings();
  const { run, items, itemTotal } = data;
  return (
    <div>
      <Link href="/rider/dashboard" className="text-xs font-bold text-brand-700">← My delivery runs</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3"><h1 className="font-mono text-2xl font-black sm:text-3xl">{run.runNumber}</h1><StatusBadge status={run.status} /></div>
      <div className="mt-4 grid gap-3 rounded-2xl border bg-white p-4 text-sm sm:grid-cols-3"><p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-brand-600" /><span><strong>{run.branch.name}</strong><span className="block text-xs text-slate-500">{run.branch.city}</span></span></p><p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-brand-600" /><span><strong>{formatDate(run.date)}</strong><span className="block text-xs text-slate-500">Handover {titleCase(run.handoverStatus)}</span></span></p><p className="flex items-center gap-2"><Truck className="h-4 w-4 text-brand-600" /><span><strong>{run.vehicle?.registrationNumber ?? "No vehicle"}</strong><span className="block text-xs text-slate-500">Completion {titleCase(run.completionStatus)}</span></span></p></div>
      {itemTotal > items.length && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">This run has {itemTotal} items but only the first {items.length} can be displayed here. Contact the branch for the complete manifest before proceeding.</p>}
      <div className="mt-6 space-y-5">{items.length ? items.map((item) => <RiderShipmentCard key={item._id} {...serialize({
        runId: run._id, runStatus: run.status, itemId: item._id, shipmentId: item.shipment?._id ?? "", awbNumber: item.awbNumber,
        itemStatus: item.status, shipmentStatus: item.shipment?.currentStatus ?? "unavailable", receiver: item.shipment?.receiverSnapshot ?? null,
        payment: item.shipment?.payment ?? null, specialInstructions: item.shipment?.parcelDetails.specialInstructions,
        deliveryAttemptCount: item.shipment?.deliveryAttemptCount ?? 0, maxDeliveryAttempts: settings.delivery.maxDeliveryAttempts,
        failedReasons: settings.delivery.failedReasons, proof: settings.delivery.proof,
      })} />) : <EmptyState title="No parcels in this run" description="Contact the branch dispatcher. Do not accept custody of unlisted parcels." />}</div>
    </div>
  );
}
