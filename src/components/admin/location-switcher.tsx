"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Check, ChevronDown, LoaderCircle, MapPin } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { cn } from "@/lib/utils";

export type LocationOption = { _id: string; name: string; code: string; city?: string; locationType?: string };

export function LocationSwitcher({ branches, activeBranch }: { branches: LocationOption[]; activeBranch: LocationOption | null }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [open]);

  async function choose(branchId: string | null) {
    if (pending || (branchId ?? null) === (activeBranch?._id ?? null)) { setOpen(false); return; }
    setPending(true); setError("");
    try {
      await apiRequest("/api/v1/active-location", { method: "PUT", body: JSON.stringify({ branchId }) });
      setOpen(false); router.refresh();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPending(false); }
  }

  return <div className="relative" ref={ref}>
    <button type="button" onClick={() => setOpen(!open)} disabled={pending} aria-expanded={open} aria-haspopup="menu" className="flex h-11 w-72 max-w-full shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left transition-colors hover:bg-slate-50 disabled:opacity-60">
      <span className="rounded-lg bg-brand-50 p-1.5 text-brand-700"><MapPin className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">Active location</span><span className="block truncate text-xs font-black text-ink">{pending ? "Updating scope…" : activeBranch ? `${activeBranch.name} · ${activeBranch.code}` : "All authorized locations"}</span></span>
      {pending ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-slate-400" /> : <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />}
    </button>
    {open && <div role="menu" className="absolute left-0 top-full z-50 mt-2 max-h-[calc(100vh_-_var(--admin-header-height)_-_1rem)] w-80 max-w-[calc(100vw-2rem)] animate-popover overflow-y-auto overscroll-contain rounded-2xl border bg-white p-2 shadow-soft">
      <p className="px-3 pb-2 pt-1 text-[11px] font-bold leading-5 text-slate-500">Choose a filter for dashboards and lists. Your assigned permissions do not change.</p>
      <button role="menuitemradio" aria-checked={!activeBranch} onClick={() => choose(null)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50"><Building2 className="h-4 w-4 text-slate-400" /><span className="flex-1 font-semibold">All authorized locations</span>{!activeBranch && <Check className="h-4 w-4 text-accent-600" />}</button>
      {branches.map((branch) => <button role="menuitemradio" aria-checked={activeBranch?._id === branch._id} key={branch._id} onClick={() => choose(branch._id)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50"><Building2 className="h-4 w-4 text-slate-400" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{branch.name} · {branch.code}</span><span className="block truncate text-[11px] text-slate-400">{branch.locationType === "hub" ? "Hub" : "Branch"}{branch.city ? ` · ${branch.city}` : ""}</span></span>{activeBranch?._id === branch._id && <Check className="h-4 w-4 text-accent-600" />}</button>)}
      {!branches.length && <p className="p-3 text-xs leading-5 text-slate-500">No active branch or hub is assigned to this account.</p>}
      {error && <p role="alert" className="m-2 rounded-xl bg-red-50 p-3 text-xs leading-5 text-red-700">{error}</p>}
    </div>}
  </div>;
}
