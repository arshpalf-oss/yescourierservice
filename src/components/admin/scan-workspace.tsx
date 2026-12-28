"use client";

import { useState, type ReactNode } from "react";
import { Layers3, ScanLine } from "lucide-react";

export function ScanWorkspace({ single, bulk, bulkEnabled, initialBulk = false }: { single: ReactNode; bulk: ReactNode; bulkEnabled: boolean; initialBulk?: boolean }) {
  const [tab, setTab] = useState<"single" | "bulk">(initialBulk && bulkEnabled ? "bulk" : "single");
  if (!bulkEnabled) return single;
  return <div>
    <div className="mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border bg-white p-1" role="tablist" aria-label="Scan workflow">
      <button type="button" role="tab" aria-selected={tab === "single"} onClick={() => setTab("single")} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-bold ${tab === "single" ? "bg-ink text-white" : "text-slate-600 hover:bg-slate-50"}`}><ScanLine className="h-4 w-4" />Single scan</button>
      <button type="button" role="tab" aria-selected={tab === "bulk"} onClick={() => setTab("bulk")} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-bold ${tab === "bulk" ? "bg-ink text-white" : "text-slate-600 hover:bg-slate-50"}`}><Layers3 className="h-4 w-4" />Bulk sessions</button>
    </div>
    <div role="tabpanel">{tab === "single" ? single : bulk}</div>
  </div>;
}
