"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";

export function ReturnActions({ id, canComplete, status }: { id: string; canComplete: boolean; status: string }) {
  const [receivedByName, setReceivedByName] = useState(""); const [note, setNote] = useState("");
  const { loading, error, run } = useOperation(); const router = useRouter(); const { notify } = useToast();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const response = await run(`/api/v1/returns/${id}/complete`, { receivedByName, note: note || undefined });
    if (response) { notify("Return completed and sender handover recorded"); router.refresh(); }
  }
  if (!canComplete) return <p className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">Completion is available only after the return manifest is received at the original origin, the shipment is in origin-branch custody, and your account has return permission at that location. Current status: <strong>{status.replaceAll("_", " ")}</strong>.</p>;
  return <form onSubmit={submit} className="space-y-4">{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}<p className="rounded-xl bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">Confirm only when the parcel has physically been handed to the sender at the original origin. This appends a terminal shipment event; it cannot be undone.</p><Field label="Sender / recipient name" htmlFor="return-recipient" required><Input id="return-recipient" value={receivedByName} onChange={(event) => setReceivedByName(event.target.value)} required minLength={2} maxLength={120} autoComplete="off" /></Field><Field label="Handover note (optional)" htmlFor="return-note"><Textarea id="return-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></Field><Button type="submit" loading={loading}><PackageCheck className="h-4 w-4" />Complete sender handover</Button></form>;
}
