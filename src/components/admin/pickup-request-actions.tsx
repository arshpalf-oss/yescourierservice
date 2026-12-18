"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";

interface BranchOption { _id: string; name: string; code: string; city: string }
interface Props {
  id: string; status: string; assignedBranchId: string | null; assignedBranchLabel?: string; notes?: string;
  branches: BranchOption[]; canUnassign: boolean;
}
const transitions: Record<string, string[]> = { new: ["new", "contacted", "scheduled", "cancelled"], contacted: ["contacted", "scheduled", "cancelled"], scheduled: ["scheduled", "cancelled"], completed: [], cancelled: [] };

export function PickupRequestActions({ id, status, assignedBranchId, assignedBranchLabel, notes, branches, canUnassign }: Props) {
  const [nextStatus, setNextStatus] = useState(status); const [branchId, setBranchId] = useState(assignedBranchId ?? "");
  const [nextNotes, setNextNotes] = useState(notes ?? ""); const [reason, setReason] = useState("");
  const { loading, error, run } = useOperation(); const router = useRouter(); const { notify } = useToast();
  const allowed = transitions[status] ?? [];
  async function submit(event: FormEvent) {
    event.preventDefault();
    const response = await run(`/api/v1/admin/pickup-requests/${id}`, {
      status: nextStatus, notes: nextNotes,
      assignedBranchId: branchId === (assignedBranchId ?? "") ? undefined : branchId || null,
      reason,
    }, { method: "PATCH", idempotent: false });
    if (response) { notify("Pickup request updated"); setReason(""); router.refresh(); }
  }
  if (!allowed.length) return <p className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">Completed and cancelled pickup requests are read-only.</p>;
  const currentMissing = assignedBranchId && !branches.some((branch) => branch._id === assignedBranchId);
  return <form onSubmit={submit} className="space-y-4">{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p>}<Field label="Triage status" htmlFor="pickup-status"><Select id="pickup-status" value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}>{allowed.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</Select></Field><Field label="Assigned pickup branch" htmlFor="pickup-branch" required={nextStatus === "scheduled"} hint="Only active branches with pickup operations in your authorized scope are listed."><Select id="pickup-branch" value={branchId} onChange={(event) => setBranchId(event.target.value)} required={nextStatus === "scheduled"}><option value="" disabled={!canUnassign}>{canUnassign ? "Unassigned regional queue" : "Select branch"}</option>{currentMissing && <option value={assignedBranchId ?? ""}>{assignedBranchLabel ?? "Current branch"} · current/inactive</option>}{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name} · {branch.city}</option>)}</Select></Field><Field label="Internal triage notes" htmlFor="pickup-notes"><Textarea id="pickup-notes" value={nextNotes} onChange={(event) => setNextNotes(event.target.value)} maxLength={2000} className="min-h-28" /></Field><Field label="Audited change reason" htmlFor="pickup-reason" required><Textarea id="pickup-reason" value={reason} onChange={(event) => setReason(event.target.value)} required minLength={5} maxLength={1000} /></Field><p className="rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-900">Scheduling requires an assigned branch. After scheduling, use the New booking screen with pickup-requested mode to create the operational shipment. Completed requests remain read-only in this triage screen.</p><Button type="submit" loading={loading} disabled={nextStatus === "scheduled" && !branchId}><CalendarCheck className="h-4 w-4" />Save pickup triage</Button></form>;
}
