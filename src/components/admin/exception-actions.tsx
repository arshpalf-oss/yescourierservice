"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";

export function ExceptionActions({ id, status, canManage }: { id: string; status: string; canManage: boolean }) {
  const [nextStatus, setNextStatus] = useState(status === "open" ? "in_progress" : "resolved");
  const [action, setAction] = useState(""); const [notes, setNotes] = useState("");
  const { loading, error, run } = useOperation(); const router = useRouter(); const { notify } = useToast();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const response = await run(`/api/v1/admin/exceptions/${id}/resolve`, { status: nextStatus, resolutionAction: action, resolutionNotes: notes }, { method: "POST", idempotent: false });
    if (response) { notify("Exception case updated"); router.refresh(); }
  }
  if (!canManage || !["open", "in_progress"].includes(status)) return <p className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">This case is read-only for your account or is already resolved/closed. Resolved cases cannot be edited; create a new linked case if further investigation is needed.</p>;
  const options = status === "open" ? [["in_progress", "Start investigation"], ["resolved", "Resolve case"]] : [["in_progress", "Continue investigation"], ["resolved", "Resolve case"], ["closed", "Resolve & close case"]];
  return <form onSubmit={submit} className="space-y-4">{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p>}<Field label="Case status" htmlFor="exception-status"><Select id="exception-status" value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field><Field label="Action taken" htmlFor="exception-action" required><Input id="exception-action" value={action} onChange={(event) => setAction(event.target.value)} required minLength={3} maxLength={150} placeholder="Investigation or resolution action" /></Field><Field label="Evidence & resolution notes" htmlFor="exception-notes" required hint="Minimum 5 characters. Notes and actor are stored in the admin audit log."><Textarea id="exception-notes" value={notes} onChange={(event) => setNotes(event.target.value)} required minLength={5} maxLength={2000} className="min-h-32" /></Field><Button type="submit" loading={loading}><ShieldCheck className="h-4 w-4" />Save case update</Button></form>;
}
