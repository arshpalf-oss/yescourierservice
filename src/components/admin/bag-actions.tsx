"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole, PackageMinus, PackagePlus } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/shared/toast";

export function BagActions({ bagId, code, originBranchId, status }: { bagId: string; code: string; originBranchId: string; status: string }) {
  const [awb, setAwb] = useState(""); const [reason, setReason] = useState(""); const { loading, error, run } = useOperation(); const router = useRouter(); const { notify } = useToast();
  async function mutate(action: "add_shipment" | "remove_shipment" | "seal", event?: FormEvent) {
    event?.preventDefault();
    const response = await run(`/api/v1/scans/bag`, { code, branchId: originBranchId, action, shipmentCode: action === "seal" ? undefined : awb, reason: reason || undefined });
    if (response) { notify(String(response.message ?? "Bag operation completed")); setAwb(""); setReason(""); router.refresh(); }
  }
  if (status !== "open") return <div className="rounded-2xl border bg-slate-50 p-4 text-sm text-slate-600">This bag is <strong>{status.replaceAll("_", " ")}</strong>. Contents can no longer be edited through the open-bag workflow.</div>;
  return <div className="space-y-4"><form onSubmit={(event) => mutate("add_shipment", event)} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><Field label="Add sorted shipment AWB" htmlFor="bag-add-awb" required><Input id="bag-add-awb" value={awb} onChange={(e) => setAwb(e.target.value.toUpperCase())} required className="font-mono" placeholder="YCS-2026-00000001" /></Field><Button type="submit" loading={loading}><PackagePlus className="h-4 w-4" />Add parcel</Button></form><form onSubmit={(event) => mutate("remove_shipment", event)} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><Field label="Remove shipment AWB" htmlFor="bag-remove-awb" required><Input id="bag-remove-awb" value={awb} onChange={(e) => setAwb(e.target.value.toUpperCase())} required className="font-mono" /></Field><Button type="submit" variant="outline" loading={loading}><PackageMinus className="h-4 w-4" />Remove</Button></form><Field label="Removal reason (audited)" htmlFor="bag-reason"><Textarea id="bag-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}<div className="border-t pt-4"><Button type="button" variant="secondary" loading={loading} onClick={() => mutate("seal")} disabled={false}><LockKeyhole className="h-4 w-4" />Seal bag & verify contents</Button><p className="mt-2 text-xs leading-5 text-slate-500">Sealing checks that the bag count, shipment IDs and current custody all reconcile. Server record: {bagId}.</p></div></div>;
}
