"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0";

export function PwaStatus({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState("Checking browser capabilities…");
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let active = true;
    if (!("serviceWorker" in navigator)) { setStatus("Service worker unsupported in this browser; manual refresh required."); return; }
    if (process.env.NODE_ENV !== "production") { setStatus("Development mode: service worker is not registered."); return; }
    navigator.serviceWorker.register("/sw.js").then((value) => {
      if (!active) return;
      setRegistration(value); setStatus(value.active ? "Service worker active; network is used for authenticated pages." : "Service worker registered; activation is pending.");
      value.addEventListener("updatefound", () => {
        const worker = value.installing;
        worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) setStatus("A new web version is installed and ready after reload."); });
      });
    }).catch(() => { if (active) setStatus("Service worker could not be registered; use the browser refresh command."); });
    return () => { active = false; };
  }, []);

  async function checkUpdate() {
    if (!registration) { setStatus("No active service worker registration is available to check."); return; }
    setChecking(true);
    try { await registration.update(); setStatus("Update check completed. Reload if the browser reports a new version; app-store updates are not managed here."); }
    catch { setStatus("The browser could not check for an update. Check your connection and try again."); }
    finally { setChecking(false); }
  }

  if (compact) return <span className="text-[10px] text-slate-400">YCS web v{APP_VERSION}</span>;
  return <div className="rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-500"><div className="flex items-center justify-between gap-2"><span className="font-black text-ink">YCS web v{APP_VERSION}</span><button type="button" onClick={() => void checkUpdate()} disabled={checking} className="inline-flex items-center gap-1 font-bold text-brand-700 disabled:opacity-50"><RefreshCw className={checking ? "h-3 w-3 animate-spin" : "h-3 w-3"} />Check web update</button></div><p className="mt-1">{status}</p></div>;
}

export function PwaRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
