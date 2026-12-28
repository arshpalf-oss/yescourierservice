"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, PackagePlus, Send, XCircle } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { formatMoney, titleCase } from "@/lib/utils";

interface ShipmentOption {
  _id: string; awbNumber: string; currentStatus: string; receiverCity: string;
  deliveryAttemptCount: number; paymentType?: string; codAmount?: number;
}
interface RunItem { _id: string; shipmentId: string; awbNumber: string; status: string }
interface Props {
  id: string; status: string; canManage: boolean; canHandover: boolean; canOverride: boolean;
  items: RunItem[]; eligibleShipments: ShipmentOption[]; canViewFinance: boolean;
}

export function DeliveryRunActions({ id, status, canManage, canHandover, canOverride, items, eligibleShipments, canViewFinance }: Props) {
  const [assigned, setAssigned] = useState<string[]>([]);
  const [handover, setHandover] = useState<string[]>([]);
  const [overrideReason, setOverrideReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [showCancel, setShowCancel] = useState(false);
  const { loading, error, run } = useOperation();
  const router = useRouter();
  const { notify } = useToast();
  const pendingHandover = items.filter((item) => item.status === "assigned");

  async function execute(url: string, body: Record<string, unknown>, idempotent = true, success = "Delivery run updated") {
    const response = await run(url, body, { idempotent });
    if (response) {
      notify(typeof response.message === "string" ? response.message : success);
      router.refresh();
    }
    return response;
  }
  function toggle(setter: React.Dispatch<React.SetStateAction<string[]>>, idValue: string, checked: boolean) {
    setter((current) => checked ? (current.includes(idValue) || current.length >= 500 ? current : [...current, idValue]) : current.filter((item) => item !== idValue));
  }
  async function assign(event: FormEvent) {
    event.preventDefault();
    const response = await execute(`/api/v1/delivery-runs/${id}/assignments`, { shipmentIds: assigned, ruleOverrideReason: overrideReason || undefined }, true, "Parcels assigned");
    if (response) { setAssigned([]); setOverrideReason(""); }
  }
  async function handOver(event: FormEvent) {
    event.preventDefault();
    const response = await execute(`/api/v1/delivery-runs/${id}/handover`, { shipmentIds: handover }, true, "Physical handover recorded");
    if (response) setHandover([]);
  }

  const canAssign = canManage && ["draft", "assigned"].includes(status);
  const canHandOver = canHandover && ["assigned", "handed_over"].includes(status) && pendingHandover.length > 0;
  const canCancel = canManage && ["draft", "assigned"].includes(status);
  const canReconcile = canManage && status === "completed";
  if (!canAssign && !canHandOver && !canCancel && !canReconcile) {
    return <p className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">No staff actions are available for this run state or your permissions. Rider delivery actions are available in the rider portal.</p>;
  }

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p>}
      {canAssign && <section className="rounded-2xl border p-4">
        <h3 className="flex items-center gap-2 text-sm font-black"><PackagePlus className="h-4 w-4 text-brand-600" />Assign eligible parcels</h3>
        {eligibleShipments.length ? <form onSubmit={assign} className="mt-3 space-y-3">
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {eligibleShipments.map((shipment) => <label key={shipment._id} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs hover:border-brand-400 has-checked:border-brand-500 has-checked:bg-brand-50/50">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={assigned.includes(shipment._id)} onChange={(event) => toggle(setAssigned, shipment._id, event.target.checked)} />
              <span><span className="block font-mono font-black">{shipment.awbNumber}</span><span className="mt-1 block text-slate-500">{shipment.receiverCity} · {titleCase(shipment.currentStatus)} · {shipment.deliveryAttemptCount} attempts{canViewFinance && shipment.paymentType === "cod" ? ` · COD ${formatMoney(shipment.codAmount)}` : ""}</span></span>
            </label>)}
          </div>
          {canOverride && <Field label="Rule override reason (when required)" htmlFor="assignment-override"><Textarea id="assignment-override" value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} minLength={5} /></Field>}
          <Button type="submit" size="sm" loading={loading} disabled={!assigned.length}>Assign {assigned.length || ""} parcel{assigned.length === 1 ? "" : "s"}</Button>
        </form> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">No additional eligible loose parcels are available at this branch.</p>}
      </section>}

      {canHandOver && <section className="rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4">
        <h3 className="flex items-center gap-2 text-sm font-black"><Send className="h-4 w-4 text-cyan-700" />Physical rider handover</h3>
        <p className="mt-1 text-xs leading-5 text-slate-600">Scan or select each parcel actually transferred. The rider can start only after the run handover is complete.</p>
        <form onSubmit={handOver} className="mt-3 space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {pendingHandover.map((item) => <label key={item._id} className="flex items-center gap-2 rounded-xl bg-white p-3 font-mono text-xs font-bold"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={handover.includes(item.shipmentId)} onChange={(event) => toggle(setHandover, item.shipmentId, event.target.checked)} />{item.awbNumber}</label>)}
          </div>
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={() => setHandover(pendingHandover.map((item) => item.shipmentId))}>Select all pending</Button><Button type="submit" size="sm" loading={loading} disabled={!handover.length}>Confirm {handover.length || ""} handed over</Button></div>
        </form>
      </section>}

      {canReconcile && <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
        <h3 className="flex items-center gap-2 text-sm font-black"><CheckCheck className="h-5 w-5 text-emerald-700" />Reconcile completed run</h3>
        <p className="mt-1 text-xs leading-5 text-slate-600">Every item must be delivered, returned, or cancelled. Returned parcels must already be physically back at this branch with no active run assignment.</p>
        <Button type="button" className="mt-4" loading={loading} onClick={() => execute(`/api/v1/delivery-runs/${id}/reconcile`, {}, false, "Delivery run reconciled")}>Reconcile run</Button>
      </section>}

      {canCancel && <section className="rounded-2xl border border-red-200 p-4">
        {!showCancel ? <Button type="button" variant="ghost" className="text-red-700" onClick={() => setShowCancel(true)}><XCircle className="h-4 w-4" />Cancel draft/assigned run</Button> : <form onSubmit={async (event) => { event.preventDefault(); const response = await execute(`/api/v1/delivery-runs/${id}/cancel`, { reason: cancelReason }, false, "Delivery run cancelled"); if (response) setShowCancel(false); }} className="space-y-3">
          <Field label="Cancellation reason" htmlFor="run-cancel-reason" required><Textarea id="run-cancel-reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} required minLength={5} maxLength={1000} /></Field>
          <p className="text-xs leading-5 text-red-800">Assigned parcels return to destination-branch custody. Handed-over or active runs cannot be cancelled here.</p>
          <div className="flex gap-2"><Button type="submit" variant="danger" size="sm" loading={loading}>Confirm cancellation</Button><Button type="button" variant="ghost" size="sm" onClick={() => setShowCancel(false)}>Keep run</Button></div>
        </form>}
      </section>}
    </div>
  );
}
