"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ListRestart, LoaderCircle, Pause, Play, ScanLine, Trash2 } from "lucide-react";
import { apiRequest, errorMessage, newIdempotencyKey } from "@/components/shared/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { CameraScanner } from "@/components/admin/camera-scanner";
import { StatusBadge } from "@/components/shared/status-badge";
import { titleCase } from "@/lib/utils";

type Mode = "inbound" | "bag" | "manifest" | "receipt" | "drs" | "handover" | "delivery" | "booking" | "tracking";
type Branch = { _id: string; name: string; code: string; city: string; locationType: string };
type Session = {
  _id: string; sessionKey: string; mode: Mode; status: "active" | "paused" | "ended";
  branch: string | { _id: string; name?: string; code?: string }; totalItems: number; acceptedCount: number;
  duplicateCount: number; errorCount: number; removedCount: number; createdAt: string;
  context?: { manifestId?: string; receivedAwbs?: string[]; receiptCompleted?: boolean; receiptResult?: Record<string, unknown>; receiptPayload?: { manifestId: string; damagedAwbs: string[]; notes: string; idempotencyKey: string } };
};
type Item = {
  _id: string; sequence: number; code: string; normalizedCode: string; action: string;
  status: "processing" | "accepted" | "duplicate" | "error" | "removed"; message: string;
  result?: { pendingReceipt?: boolean; receiptFinalized?: boolean; manifestId?: string; [key: string]: unknown } | null;
  idempotencyKey: string; payload: Record<string, unknown>; attemptCount: number; removalReason?: string;
};
type Detail = { session: Session; items: Item[]; itemTotal: number; complete: boolean };
type Response = { session?: Session; item?: Item; duplicate?: boolean; error?: boolean; cleaned?: number; result?: Record<string, unknown> };

const ACTIONS: Record<Mode, string[]> = {
  inbound: ["accept_origin", "inward", "sort", "damage", "missing", "investigate", "override", "hand_over", "receive_from_rider"],
  booking: ["accept_origin", "inward", "sort"],
  bag: ["add_shipment", "remove_shipment", "seal"],
  manifest: ["seal", "dispatch", "reconcile"],
  receipt: ["stage"], drs: ["assign"], handover: ["hand_over"],
  delivery: ["out_for_delivery", "deliver", "fail", "return", "receive_from_rider"], tracking: ["lookup"],
};
const PAYLOAD_HINTS: Partial<Record<Mode, string>> = {
  bag: 'add/remove: {"shipmentCode":"YCS-2026-00000001"}; seal: {}',
  manifest: 'seal: {"expectedParcelCount":10}; dispatch/reconcile: {"overrideReason":"Verified physical count"}',
  receipt: '{"manifestId":"64b000000000000000000106"}',
  drs: '{"runId":"64b000000000000000000106","ruleOverrideReason":"Authorized dispatcher review"}',
  handover: '{"runId":"64b000000000000000000106"}',
  delivery: 'deliver: {"recipientName":"Receiver Name","paymentMode":"cash"}; fail: {"outcome":"reattempt","reason":"Customer unavailable"}',
  inbound: 'damage/missing/investigate: {"reason":"Physical inspection note"}; override also needs targetStatus',
};
const branchIdOf = (session: Session) => typeof session.branch === "string" ? session.branch : session.branch._id;
const lines = (value: string) => [...new Set(value.split(/[\n,\s]+/).map((entry) => entry.trim().toUpperCase()).filter(Boolean))].sort();

export function BulkScanWorkbench({ branches, modes, initialSessionId }: { branches: Branch[]; modes: Mode[]; initialSessionId?: string }) {
  const [branchId, setBranchId] = useState(branches[0]?._id ?? "");
  const [mode, setMode] = useState<Mode>(modes[0] ?? "inbound");
  const [action, setAction] = useState<string>(ACTIONS[modes[0] ?? "inbound"][0] ?? "accept_origin");
  const [session, setSession] = useState<Session | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [code, setCode] = useState("");
  const [payloadText, setPayloadText] = useState("{}");
  const [manifestId, setManifestId] = useState("");
  const [damagedText, setDamagedText] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const createKey = useRef(newIdempotencyKey());
  const createFingerprint = useRef("");
  const itemKey = useRef(newIdempotencyKey());
  const itemFingerprint = useRef("");
  const receiptKey = useRef(newIdempotencyKey());
  const receiptFingerprint = useRef("");
  const cameraCodesRef = useRef<Set<string>>(new Set());
  const cameraSessionRef = useRef("");

  const applyDetail = useCallback((detail: Detail) => {
    if (cameraSessionRef.current !== detail.session._id) {
      cameraSessionRef.current = detail.session._id;
      cameraCodesRef.current.clear();
    }
    setSession(detail.session); setItems(detail.items); setMode(detail.session.mode);
    const receipt = detail.session.context?.receiptPayload;
    setManifestId(receipt?.manifestId ?? detail.session.context?.manifestId ?? "");
    setDamagedText(receipt?.damagedAwbs.join("\n") ?? "");
    setNotes(receipt?.notes ?? "");
    if (receipt) { receiptKey.current = receipt.idempotencyKey; receiptFingerprint.current = JSON.stringify({ manifestId: receipt.manifestId, damagedAwbs: receipt.damagedAwbs, notes: receipt.notes }); }
  }, []);
  const refresh = useCallback(async (id: string) => {
    applyDetail(await apiRequest<Detail>(`/api/v1/scan-sessions/${id}`));
  }, [applyDetail]);
  const loadSession = useCallback(async (id: string) => {
    setBusy("load"); setError("");
    try { await refresh(id); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }, [refresh]);
  const loadSessions = useCallback(async () => {
    setBusy("list"); setError("");
    try {
      const result = await apiRequest<{ sessions: Session[] }>("/api/v1/scan-sessions?page=1&limit=25");
      setSessions(result.sessions);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }, []);

  useEffect(() => {
    if (initialSessionId) void loadSession(initialSessionId);
    else void loadSessions();
  }, [initialSessionId, loadSession, loadSessions]);
  useEffect(() => {
    if (session && !ACTIONS[session.mode].includes(action)) setAction(ACTIONS[session.mode][0] ?? "lookup");
  }, [session, action]);

  async function createSession(event: FormEvent) {
    event.preventDefault();
    if (!branchId) { setError("Select the physical scanning branch or hub."); return; }
    const fingerprint = JSON.stringify({ branchId, mode });
    if (createFingerprint.current !== fingerprint) { createFingerprint.current = fingerprint; createKey.current = newIdempotencyKey(); }
    setBusy("create"); setError(""); setNotice("");
    try {
      const response = await apiRequest<Response>("/api/v1/scan-sessions", { method: "POST", body: JSON.stringify({ branchId, mode, idempotencyKey: createKey.current }) });
      if (!response.session) throw new Error("The session response was incomplete; retry with the same key.");
      applyDetail({ session: response.session, items: [], itemTotal: 0, complete: true });
      setSessions((current) => [response.session!, ...current.filter((entry) => entry._id !== response.session!._id)]);
      setNotice(response.duplicate ? "Existing session replay confirmed." : "Durable scan session created.");
      createKey.current = newIdempotencyKey(); createFingerprint.current = "";
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  function payloadObject(): Record<string, unknown> {
    const value: unknown = JSON.parse(payloadText || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Payload must be a JSON object.");
    return value as Record<string, unknown>;
  }

  async function sendItem(retryItem?: Item, scannedCode?: string) {
    if (!session) return;
    setBusy(retryItem ? `retry:${retryItem._id}` : "item"); setError(""); setNotice("");
    try {
      const payload = retryItem ? retryItem.payload : payloadObject();
      const itemCode = (retryItem?.normalizedCode ?? scannedCode ?? code).trim().toUpperCase();
      const itemAction = retryItem?.action ?? action;
      const key = retryItem?.idempotencyKey ?? itemKey.current;
      if (!retryItem) {
        const fingerprint = JSON.stringify({ sessionId: session._id, branchId: branchIdOf(session), itemCode, itemAction, payload });
        if (itemFingerprint.current !== fingerprint) { itemFingerprint.current = fingerprint; itemKey.current = newIdempotencyKey(); }
      }
      // Mark a camera code only after local payload validation and immediately
      // before the network request. A timeout remains non-repeatable automatically,
      // while a JSON error leaves the code available after the user fixes it.
      if (scannedCode) cameraCodesRef.current.add(itemCode);
      const response = await apiRequest<Response>(`/api/v1/scan-sessions/${session._id}/items${retryItem ? "?retry=true" : ""}`, {
        method: "POST", body: JSON.stringify({ sessionId: session._id, branchId: branchIdOf(session), code: itemCode, action: itemAction, payload, idempotencyKey: retryItem ? key : itemKey.current }),
      });
      setNotice(response.error ? "The item error was saved; use Retry same key to reconcile it." : response.duplicate ? "Idempotent replay confirmed; no second domain mutation was requested." : "Item result saved in the durable ledger.");
      if (!retryItem) { itemKey.current = newIdempotencyKey(); itemFingerprint.current = ""; setCode(""); setPayloadText("{}"); }
      await refresh(session._id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  async function submitScanned(scannedCode: string) {
    if (!session || session.status !== "active") return;
    const normalized = scannedCode.trim().toUpperCase();
    if (!normalized) return;
    if (cameraCodesRef.current.has(normalized)) {
      setNotice(`${normalized} was already submitted in this camera run. Use its durable ledger retry if reconciliation is needed.`);
      return;
    }
    // The workbench marks the code immediately before the network request;
    // validation failures therefore remain correctable without a duplicate submission.
    setCode(scannedCode);
    await sendItem(undefined, scannedCode);
  }

  async function changeStatus(status: Session["status"]) {
    if (!session) return;
    const reason = status === "ended" ? window.prompt("Reason for ending this scan session (at least 5 characters):") : undefined;
    if (status === "ended" && reason === null) return;
    setBusy("status"); setError(""); setNotice("");
    try {
      const response = await apiRequest<Response>(`/api/v1/scan-sessions/${session._id}`, { method: "PATCH", body: JSON.stringify({ status, reason: reason || undefined }) });
      if (response.session) setSession(response.session);
      setNotice(`Session ${status}.`); await refresh(session._id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  async function cleanup() {
    if (!session) return;
    setBusy("cleanup"); setError(""); setNotice("");
    try {
      const response = await apiRequest<Response>(`/api/v1/scan-sessions/${session._id}/cleanup`, { method: "POST", body: "{}" });
      setNotice(`${response.cleaned ?? 0} stale processing claim(s) moved to retryable error. No domain outcome was assumed.`);
      await refresh(session._id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  async function removeItem(item: Item) {
    if (!session) return;
    const reason = window.prompt("Reason for removing this pending receipt item (at least 5 characters):");
    if (reason === null) return;
    setBusy(`remove:${item._id}`); setError(""); setNotice("");
    try {
      await apiRequest(`/api/v1/scan-sessions/${session._id}/items/${item._id}/remove`, { method: "POST", body: JSON.stringify({ reason }) });
      setNotice("Pending item removed. Finalized and committed custody items cannot be removed here."); await refresh(session._id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  async function finalizeReceipt(event: FormEvent) {
    event.preventDefault(); if (!session) return;
    const damagedAwbs = lines(damagedText);
    const fingerprint = JSON.stringify({ manifestId, damagedAwbs, notes });
    if (receiptFingerprint.current !== fingerprint) { receiptFingerprint.current = fingerprint; receiptKey.current = newIdempotencyKey(); }
    setBusy("receipt"); setError(""); setNotice("");
    try {
      const response = await apiRequest<Response>(`/api/v1/scan-sessions/${session._id}/receipt/finalize`, {
        method: "POST", body: JSON.stringify({ manifestId, damagedAwbs, notes: notes || undefined, idempotencyKey: receiptKey.current }),
      });
      setNotice(response.duplicate ? "Receipt replay confirmed from the original atomic result." : "Manifest receipt and scan-session finalization committed atomically.");
      await refresh(session._id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(""); }
  }

  if (!modes.length) return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">Your role does not have bulk-scan permission for an available scan mode. Single-scan authorization is unchanged.</div>;
  const sessionBranchId = session ? branchIdOf(session) : "";
  const receiptReplay = session?.status === "ended" && session.context?.receiptCompleted;

  return <div className="space-y-6">
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <form onSubmit={createSession} className="card space-y-4 p-5">
        <div><h3 className="font-black">1. Open a durable session</h3><p className="mt-1 text-xs leading-5 text-slate-500">The branch is revalidated on every item. Creating or retrying a session never expands your assigned scope.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Physical branch / hub" htmlFor="bulk-branch" required><Select id="bulk-branch" value={branchId} onChange={(event) => setBranchId(event.target.value)} required>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code} · {branch.name} · {branch.city}</option>)}</Select></Field>
          <Field label="Session mode" htmlFor="bulk-mode" required><Select id="bulk-mode" value={mode} onChange={(event) => { const next = event.target.value as Mode; setMode(next); setAction(ACTIONS[next][0] ?? "lookup"); setPayloadText("{}"); }}>{modes.map((entry) => <option key={entry} value={entry}>{titleCase(entry)}</option>)}</Select></Field>
        </div>
        <Button type="submit" loading={busy === "create"} disabled={!branches.length}><ScanLine className="h-4 w-4" />Create / replay session</Button>
      </form>
      <aside className="card p-5"><div className="flex items-center justify-between gap-3"><h3 className="font-black">Durable sessions</h3><Button type="button" variant="ghost" size="sm" onClick={() => void loadSessions()} loading={busy === "list"}><ListRestart className="h-4 w-4" />Refresh</Button></div><div className="mt-3 max-h-64 space-y-2 overflow-y-auto">{sessions.length ? sessions.map((entry) => <button type="button" key={entry._id} onClick={() => void loadSession(entry._id)} className={`w-full rounded-xl border p-3 text-left text-xs ${session?._id === entry._id ? "border-brand-500 bg-brand-50" : "bg-white hover:bg-slate-50"}`}><span className="flex items-center justify-between gap-2"><strong className="font-mono">{entry.sessionKey}</strong><StatusBadge status={entry.status} /></span><span className="mt-1 block text-slate-500">{titleCase(entry.mode)} · {entry.totalItems} items · {entry.errorCount} errors</span></button>) : <p className="rounded-xl border border-dashed p-4 text-center text-xs text-slate-400">No sessions loaded in this scope.</p>}</div></aside>
    </div>

    {session && <section className="card space-y-5 p-5 sm:p-6">
      <div className="flex flex-col gap-4 border-b pb-5 lg:flex-row lg:items-start lg:justify-between"><div><p className="text-xs font-black uppercase tracking-wide text-brand-600">{titleCase(session.mode)} session</p><h3 className="mt-1 break-all font-mono text-xl font-black">{session.sessionKey}</h3><p className="mt-2 text-xs leading-5 text-slate-500">Branch {sessionBranchId} · {session.totalItems} total · {session.acceptedCount} accepted · {session.duplicateCount} replays · {session.errorCount} errors · {session.removedCount} removed</p></div><div className="flex flex-wrap gap-2"><StatusBadge status={session.status} />{session.status === "active" && <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus("paused")} loading={busy === "status"}><Pause className="h-4 w-4" />Pause</Button>}{session.status === "paused" && <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus("active")} loading={busy === "status"}><Play className="h-4 w-4" />Resume</Button>}{session.status !== "ended" && <><Button type="button" size="sm" variant="outline" onClick={() => void cleanup()} loading={busy === "cleanup"}>Clean stale claims</Button><Button type="button" size="sm" variant="ghost" onClick={() => void changeStatus("ended")} loading={busy === "status"}>End session</Button></>}</div></div>

      {session.status === "active" && <form onSubmit={(event) => { event.preventDefault(); void sendItem(); }} className="space-y-4 rounded-2xl bg-slate-50 p-4">
        <h4 className="font-black">2. Submit an item</h4>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Code / AWB" htmlFor="bulk-code" required><Input id="bulk-code" value={code} onChange={(event) => setCode(event.target.value)} required minLength={3} maxLength={80} className="font-mono" autoComplete="off" /></Field><Field label="Action" htmlFor="bulk-action" required><Select id="bulk-action" value={action} onChange={(event) => setAction(event.target.value)}>{ACTIONS[session.mode].map((entry) => <option key={entry} value={entry}>{titleCase(entry)}</option>)}</Select></Field></div>
        <CameraScanner onResult={submitScanned} continuous label="Start continuous camera" />
        <p className="text-xs leading-5 text-slate-500">Camera codes are submitted automatically through this session. Immediate repeat frames and codes already submitted in this camera run are suppressed; pause/resume preserves the durable session and its retry keys.</p>
        <Field label="Authorized action payload (JSON)" htmlFor="bulk-payload" required hint={PAYLOAD_HINTS[session.mode] ?? "Controlled code, branch, session, action and idempotency fields are supplied separately."}><Textarea id="bulk-payload" value={payloadText} onChange={(event) => setPayloadText(event.target.value)} className="min-h-28 font-mono text-xs" spellCheck={false} /></Field>
        <Button type="submit" loading={busy === "item"} disabled={Boolean(busy) || !code.trim()}><ScanLine className="h-4 w-4" />Submit through existing domain service</Button>
        <p className="text-xs leading-5 text-slate-500">A network retry keeps the same key. After a reload, use the item’s Retry button; its sanitized payload and key come from the durable ledger.</p>
      </form>}

      {session.mode === "receipt" && (session.status !== "ended" || receiptReplay) && <form onSubmit={finalizeReceipt} className="space-y-4 rounded-2xl border border-brand-200 bg-brand-50/60 p-4"><h4 className="font-black">Atomic manifest receipt</h4><p className="text-xs leading-5 text-brand-900">Finalization derives AWBs from durable items, preserves duplicate scans, and commits the existing whole-manifest receipt with session completion in one transaction.</p><div className="grid gap-4 sm:grid-cols-2"><Field label="Manifest ID" htmlFor="receipt-manifest" required><Input id="receipt-manifest" value={manifestId} onChange={(event) => setManifestId(event.target.value)} required className="font-mono" /></Field><Field label="Damaged AWBs (optional)" htmlFor="receipt-damaged"><Textarea id="receipt-damaged" value={damagedText} onChange={(event) => setDamagedText(event.target.value)} className="font-mono text-xs" /></Field></div><Field label="Receipt notes" htmlFor="receipt-notes"><Textarea id="receipt-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field><Button type="submit" loading={busy === "receipt"} disabled={!manifestId}>{receiptReplay ? "Replay atomic finalization" : "Finalize manifest receipt"}</Button></form>}

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">{error}</div>}
      {notice && <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />{notice}</div>}
      {busy && <p className="flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Working; do not submit a different operation with the same key.</p>}

      <div><h4 className="font-black">3. Durable item ledger</h4><div className="mt-3 space-y-3">{items.length ? items.map((item) => <article key={item._id} className="rounded-2xl border bg-white p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="break-all font-mono text-sm font-black">{item.sequence}. {item.normalizedCode}</p><p className="mt-1 text-xs font-semibold text-slate-500">{titleCase(item.action)} · attempt {item.attemptCount}</p></div><span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${item.status === "error" ? "bg-red-50 text-red-700" : item.status === "processing" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{item.status}</span></div><p className="mt-3 text-sm leading-6 text-slate-700">{item.message}</p>{item.removalReason && <p className="mt-2 text-xs text-slate-500">Removal reason: {item.removalReason}</p>}<details className="mt-3 rounded-xl bg-slate-50 p-3 text-xs"><summary className="cursor-pointer font-bold">Retry and payload details</summary><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-slate-600">{JSON.stringify({ idempotencyKey: item.idempotencyKey, payload: item.payload, result: item.result }, null, 2)}</pre></details>{session.status === "active" && ["error", "processing"].includes(item.status) && <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => void sendItem(item)} loading={busy === `retry:${item._id}`}>Retry same key{item.status === "processing" ? " after lease" : ""}</Button>}{session.mode === "receipt" && session.status !== "ended" && item.status === "accepted" && item.result?.pendingReceipt === true && <Button type="button" size="sm" variant="ghost" className="mt-3 text-red-700" onClick={() => void removeItem(item)} loading={busy === `remove:${item._id}`}><Trash2 className="h-4 w-4" />Remove pending item</Button>}</article>) : <p className="rounded-xl border border-dashed p-5 text-center text-sm text-slate-400">No items in this session.</p>}</div></div>
    </section>}
  </div>;
}
