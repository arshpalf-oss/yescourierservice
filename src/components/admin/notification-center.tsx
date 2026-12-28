"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Bell, Check, CheckCheck, ChevronDown, LoaderCircle, RefreshCw, X } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { cn, formatDate, titleCase } from "@/lib/utils";

type Notice = { _id: string; type: string; severity: string; title: string; body: string; entityUrl?: string; entityType?: string; readAt: string | null; createdAt: string };
type Response = { notifications: Notice[]; total: number; unreadCount: number; page: number; pages: number };

const severityStyle: Record<string, string> = { low: "bg-slate-100 text-slate-600", medium: "bg-blue-50 text-blue-700", high: "bg-amber-50 text-amber-800", critical: "bg-red-50 text-red-700" };

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Response>({ notifications: [], total: 0, unreadCount: 0, page: 1, pages: 0 });
  const [filter, setFilter] = useState<"all" | "unread" | "read">("unread");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async (read = filter) => {
    setLoading(true); setError("");
    try { setData(await apiRequest<Response>(`/api/v1/notifications?read=${read}&limit=30`)); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }, [filter]);

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60000); return () => window.clearInterval(timer); }, [load]);
  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => { if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", pointer); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", key); };
  }, [open]);

  async function changeFilter(value: "all" | "unread" | "read") { setFilter(value); await load(value); }
  async function mark(id: string, read = true) {
    try {
      await apiRequest(`/api/v1/notifications/${id}/read`, { method: "PATCH", body: JSON.stringify({ read }) });
      setData((current) => ({ ...current, notifications: current.notifications.map((item) => item._id === id ? { ...item, readAt: read ? new Date().toISOString() : null } : item), unreadCount: Math.max(0, current.unreadCount + (read ? -1 : 1)) }));
      if (filter !== "all") await load();
    } catch (cause) { setError(errorMessage(cause)); }
  }
  async function markAll() {
    try { await apiRequest("/api/v1/notifications", { method: "POST", body: JSON.stringify({}) }); await load(); }
    catch (cause) { setError(errorMessage(cause)); }
  }

  return <div className="relative" ref={ref}>
    <button type="button" onClick={() => { setOpen(!open); if (!open) void load(); }} className="relative rounded-xl border border-slate-200 p-2.5 text-slate-600 transition-colors hover:bg-slate-50" aria-label={`Notifications${data.unreadCount ? `, ${data.unreadCount} unread` : ""}`} aria-expanded={open}>
      <Bell className="h-5 w-5" />{data.unreadCount > 0 && <span className="absolute -right-1.5 -top-1.5 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black text-white" aria-live="polite">{data.unreadCount > 99 ? "99+" : data.unreadCount}</span>}
    </button>
    {open && <section className="fixed inset-x-3 top-20 z-50 flex max-h-[calc(100vh-6rem)] animate-popover flex-col overflow-hidden rounded-2xl border bg-white shadow-soft sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]" aria-label="Notification center">
      <div className="flex items-center justify-between border-b px-4 py-3"><div><h2 className="text-sm font-black">Notifications</h2><p className="text-[11px] text-slate-500">{data.unreadCount} unread in your authorized scope</p></div><div className="flex items-center gap-1"><button onClick={() => void load()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Refresh notifications"><RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /></button><button onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close notifications"><X className="h-4 w-4" /></button></div></div>
      <div className="flex items-center gap-2 border-b px-4 py-2"><label className="sr-only" htmlFor="notification-filter">Read filter</label><select id="notification-filter" value={filter} onChange={(event) => void changeFilter(event.target.value as typeof filter)} className="min-h-9 rounded-lg border bg-white px-2 text-xs font-semibold"><option value="unread">Unread</option><option value="all">All</option><option value="read">Read</option></select><button onClick={() => void markAll()} disabled={!data.unreadCount || loading} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-40"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button></div>
      {error && <p role="alert" className="bg-red-50 px-4 py-3 text-xs leading-5 text-red-700">{error}</p>}
      <div className="min-h-32 flex-1 overflow-y-auto">{loading && !data.notifications.length ? <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading notifications…</div> : data.notifications.length ? <ul className="divide-y divide-slate-100">{data.notifications.map((notice) => <li key={notice._id} className={cn("px-4 py-3", !notice.readAt && "bg-brand-50/40")}><div className="flex items-start gap-3"><span className={cn("mt-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase", severityStyle[notice.severity] ?? severityStyle.medium)}>{notice.severity}</span><div className="min-w-0 flex-1"><p className="text-sm font-bold leading-5">{notice.title}</p><p className="mt-1 text-xs leading-5 text-slate-600">{notice.body}</p><p className="mt-1 text-[10px] text-slate-400">{titleCase(notice.type)} · {formatDate(notice.createdAt, true)}</p>{notice.entityUrl && <Link href={notice.entityUrl} onClick={() => { if (!notice.readAt) void mark(notice._id); setOpen(false); }} className="mt-2 inline-flex text-xs font-bold text-brand-700">Open related record →</Link>}</div><button onClick={() => void mark(notice._id, !notice.readAt)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-brand-700" aria-label={notice.readAt ? "Mark as unread" : "Mark as read"}>{notice.readAt ? <ChevronDown className="h-4 w-4" /> : <Check className="h-4 w-4" />}</button></div></li>)}</ul> : <div className="p-8 text-center"><Bell className="mx-auto h-7 w-7 text-slate-300" /><p className="mt-3 text-sm font-bold">No notifications in this filter</p><p className="mt-1 text-xs leading-5 text-slate-500">Operational alerts will appear here when authorized events occur.</p></div>}</div>
      <div className="flex items-center gap-2 border-t bg-slate-50 px-4 py-2 text-[10px] leading-4 text-slate-500"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />In-app only. No SMS, WhatsApp, or push delivery is implied.</div>
    </section>}
  </div>;
}
