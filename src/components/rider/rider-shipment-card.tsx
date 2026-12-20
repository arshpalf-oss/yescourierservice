"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, MapPin, PackageCheck, Phone, RotateCcw, Truck, XCircle } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatMoney, titleCase } from "@/lib/utils";

interface Props {
  runId: string; runStatus: string; itemId: string; shipmentId: string; awbNumber: string; itemStatus: string; shipmentStatus: string;
  receiver: { name: string; mobile: string; address: string; city: string; state: string; pinCode: string } | null;
  payment: { paymentType: string; codAmount: number; collectionDue: number } | null;
  specialInstructions?: string; deliveryAttemptCount: number; maxDeliveryAttempts: number; failedReasons: string[];
  proof: { recipientName: boolean; signature: boolean; photo: boolean; otp: boolean };
}
type Mode = "deliver" | "fail" | "return" | null;

export function RiderShipmentCard(props: Props) {
  const [mode, setMode] = useState<Mode>(null);
  const [recipientName, setRecipientName] = useState(props.receiver?.name ?? "");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState(props.failedReasons[0] ?? "");
  const [outcome, setOutcome] = useState("reattempt");
  const [disposition, setDisposition] = useState("branch");
  const [paymentMode, setPaymentMode] = useState("cash");
  const [paymentReference, setPaymentReference] = useState("");
  const { loading, error, run } = useOperation();
  const router = useRouter();
  const { notify } = useToast();
  const collectionDue = props.payment?.collectionDue ?? 0;
  const proofBlocked = props.proof.otp || props.proof.signature || props.proof.photo;
  const canStart = props.itemStatus === "handed_over" && props.shipmentStatus === "assigned_for_delivery" && ["handed_over", "in_progress"].includes(props.runStatus);
  const canDeliver = props.itemStatus === "out_for_delivery" && props.shipmentStatus === "out_for_delivery";
  const canFail = canDeliver && props.deliveryAttemptCount < props.maxDeliveryAttempts;
  const canReturn = ["handed_over", "out_for_delivery", "failed"].includes(props.itemStatus) && ["assigned_for_delivery", "out_for_delivery", "delivery_attempt_failed"].includes(props.shipmentStatus);

  async function execute(path: string, body: Record<string, unknown>, success: string) {
    const response = await run(`/api/v1/rider/shipments/${props.shipmentId}/${path}`, body);
    if (response) {
      notify(typeof response.message === "string" ? response.message : success);
      setMode(null); setNote(""); setPaymentReference("");
      router.refresh();
    }
    return response;
  }
  async function deliver(event: FormEvent) {
    event.preventDefault();
    await execute("deliver", {
      recipientName, note: note || undefined,
      ...(collectionDue > 0 ? { paymentMode, paymentReference: paymentReference || undefined } : {}),
    }, "Delivery completed");
  }
  async function fail(event: FormEvent) {
    event.preventDefault();
    await execute("fail", { reason, note: note || undefined, outcome }, "Failed attempt recorded");
  }
  async function returnToBranch(event: FormEvent) {
    event.preventDefault();
    await execute("return", { disposition, note: note || undefined, reason: note || undefined }, "Parcel returned to branch custody");
  }

  return (
    <article className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b bg-slate-50/70 p-4">
        <div><p className="font-mono text-base font-black text-brand-800">{props.awbNumber}</p><p className="mt-1 text-xs text-slate-500">Run item {titleCase(props.itemStatus)} · {props.deliveryAttemptCount} failed attempt{props.deliveryAttemptCount === 1 ? "" : "s"}</p></div>
        <StatusBadge status={props.shipmentStatus} />
      </div>
      <div className="p-4 sm:p-5">
        {props.receiver ? <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div><p className="font-bold">{props.receiver.name}</p><a href={`tel:${props.receiver.mobile.replace(/[^+\d]/g, "")}`} className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand-700"><Phone className="h-4 w-4" />{props.receiver.mobile}</a></div>
          <div className="flex items-start gap-2 text-xs leading-5 text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><address className="not-italic">{props.receiver.address}<br />{props.receiver.city}, {props.receiver.state} {props.receiver.pinCode}</address></div>
        </div> : <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Shipment details are unavailable. Contact the branch before taking action.</p>}
        {props.specialInstructions && <p className="mt-4 rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-900"><strong>Delivery instructions:</strong> {props.specialInstructions}</p>}
        {collectionDue > 0 && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-black">Collect {formatMoney(collectionDue)} before confirming delivery</p><p className="mt-1 text-xs leading-5">{props.payment?.paymentType === "cod" ? `Includes COD ${formatMoney(props.payment.codAmount)}. ` : ""}Record the actual payment mode and reference; delivery will fail if the expected collection cannot be reconciled.</p></div>}

        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p>}
        {!mode && <div className="mt-5 flex flex-wrap gap-2">
          {canStart && <Button type="button" loading={loading} onClick={() => execute("out-for-delivery", {}, "Parcel is out for delivery")}><Truck className="h-4 w-4" />Start delivery</Button>}
          {canDeliver && <Button type="button" disabled={proofBlocked} onClick={() => { setMode("deliver"); setNote(""); }}><PackageCheck className="h-4 w-4" />Mark delivered</Button>}
          {canFail && <Button type="button" variant="outline" onClick={() => { setMode("fail"); setNote(""); }}><XCircle className="h-4 w-4" />Record failed attempt</Button>}
          {canReturn && <Button type="button" variant="ghost" onClick={() => { setMode("return"); setNote(""); }}><RotateCcw className="h-4 w-4" />Return to branch</Button>}
          {!canStart && !canDeliver && !canReturn && <p className="flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 className="h-4 w-4 text-brand-600" />No rider action is currently valid for this item.</p>}
        </div>}
        {props.itemStatus === "handed_over" && !["handed_over", "in_progress"].includes(props.runStatus) && <p className="mt-4 rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-900">The branch must complete the full run handover before any rider can start this run.</p>}
        {canDeliver && props.deliveryAttemptCount >= props.maxDeliveryAttempts && <p className="mt-3 text-xs font-bold text-red-700">Maximum failed-attempt limit reached. Return the parcel to branch for disposition.</p>}
        {proofBlocked && canDeliver && <p className="mt-3 rounded-xl bg-red-50 p-3 text-xs leading-5 text-red-800">Additional signature, photo, or OTP proof is required by current settings, but secure capture is not available in this build. Contact branch support; do not claim delivery without the required proof.</p>}

        {mode === "deliver" && <form onSubmit={deliver} className="mt-5 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
          <h3 className="font-black text-emerald-950">Confirm delivery & proof</h3>
          <Field label="Recipient name" htmlFor={`recipient-${props.itemId}`} required><Input id={`recipient-${props.itemId}`} value={recipientName} onChange={(event) => setRecipientName(event.target.value)} required minLength={2} maxLength={120} autoComplete="off" /></Field>
          <Field label="Delivery note (optional)" htmlFor={`delivery-note-${props.itemId}`}><Textarea id={`delivery-note-${props.itemId}`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></Field>
          {collectionDue > 0 && <div className="grid gap-4 sm:grid-cols-2"><Field label="Payment mode" htmlFor={`payment-mode-${props.itemId}`} required><Select id={`payment-mode-${props.itemId}`} value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)}><option value="cash">Cash</option><option value="upi_manual">UPI · manual verification</option><option value="bank_manual">Bank · manual verification</option></Select></Field><Field label="Payment reference" htmlFor={`payment-ref-${props.itemId}`} required={paymentMode !== "cash"}><Input id={`payment-ref-${props.itemId}`} value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} required={paymentMode !== "cash"} minLength={paymentMode === "cash" ? undefined : 3} maxLength={150} autoComplete="off" /></Field></div>}
          <div className="flex gap-2"><Button type="submit" loading={loading} disabled={proofBlocked || (collectionDue > 0 && paymentMode !== "cash" && paymentReference.trim().length < 3)}>Confirm delivery{collectionDue > 0 ? " & collection" : ""}</Button><Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button></div>
        </form>}

        {mode === "fail" && <form onSubmit={fail} className="mt-5 space-y-4 rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
          <h3 className="font-black text-amber-950">Record failed delivery attempt</h3>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Configured reason" htmlFor={`fail-reason-${props.itemId}`} required><Select id={`fail-reason-${props.itemId}`} value={reason} onChange={(event) => setReason(event.target.value)} required>{props.failedReasons.map((item) => <option key={item}>{item}</option>)}</Select></Field><Field label="Next-step intention" htmlFor={`fail-outcome-${props.itemId}`} required><Select id={`fail-outcome-${props.itemId}`} value={outcome} onChange={(event) => setOutcome(event.target.value)}>{[["reattempt", "Reattempt"], ["reschedule", "Reschedule"], ["hold", "Hold at branch"], ["support", "Customer support"], ["return", "Intend return-to-origin"], ["investigation", "Investigation"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field></div>
          <Field label="Attempt note" htmlFor={`fail-note-${props.itemId}`} required={reason === "Other"} hint="Return-to-origin is only an intention here; physical branch receipt and a separate authorized return are still required."><Textarea id={`fail-note-${props.itemId}`} value={note} onChange={(event) => setNote(event.target.value)} required={reason === "Other"} maxLength={1000} /></Field>
          <div className="flex gap-2"><Button type="submit" loading={loading}>Save failed attempt</Button><Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button></div>
        </form>}

        {mode === "return" && <form onSubmit={returnToBranch} className="mt-5 space-y-4 rounded-2xl border p-4">
          <h3 className="font-black">Physical return to branch</h3>
          <p className="text-xs leading-5 text-slate-500">Use this only when the parcel is physically handed back at the destination branch. This does not initiate return-to-origin.</p>
          <Field label="Branch disposition" htmlFor={`return-disposition-${props.itemId}`}><Select id={`return-disposition-${props.itemId}`} value={disposition} onChange={(event) => setDisposition(event.target.value)}><option value="branch">Received back at destination branch</option><option value="hold">Return and hold at branch</option></Select></Field>
          <Field label="Handover note" htmlFor={`return-note-${props.itemId}`}><Textarea id={`return-note-${props.itemId}`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></Field>
          <div className="flex gap-2"><Button type="submit" loading={loading}>Confirm physical return</Button><Button type="button" variant="ghost" onClick={() => setMode(null)}>Cancel</Button></div>
        </form>}
      </div>
    </article>
  );
}
