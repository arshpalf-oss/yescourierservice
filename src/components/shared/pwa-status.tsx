"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { apiRequest, deviceId } from "@/components/shared/api-client";

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0";
let registrationPromise: Promise<ServiceWorkerRegistration> | null = null;

type ReleaseMetadata = {
  updateAvailable: boolean; forced: boolean; minimumRequired: boolean; message: string;
  latest: { version: string; buildNumber: number; releaseNotes: string; downloadUrl?: string | null; forced: boolean; rolloutPercentage: number } | null;
};
function registerWorker(): Promise<ServiceWorkerRegistration> {
  if (!registrationPromise) registrationPromise = navigator.serviceWorker.register("/sw.js").catch((error: unknown) => { registrationPromise = null; throw error; });
  return registrationPromise;
}

export function PwaStatus({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState("Checking browser capabilities…");
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [release, setRelease] = useState<ReleaseMetadata | null>(null);
  const [releaseMessage, setReleaseMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const [activating, setActivating] = useState(false);
  const reloadRequested = useRef(false);

  const checkReleaseMetadata = useCallback(async () => {
    try {
      const query = new URLSearchParams({ currentVersion: APP_VERSION, channel: "stable", rolloutId: deviceId() });
      const response = await apiRequest<{ success: boolean; data: ReleaseMetadata }>(`/api/v1/app-version?${query}`);
      setRelease(response.data); setReleaseMessage(response.data.message);
    } catch {
      setRelease(null); setReleaseMessage("Release metadata could not be checked. This does not confirm that no update exists; check your connection or contact your administrator.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!("serviceWorker" in navigator)) { setStatus("Service worker unsupported in this browser; manual refresh required."); return; }
    if (process.env.NODE_ENV !== "production") { setStatus("Development mode: service worker is not registered."); return; }
    void checkReleaseMetadata();
    const onControllerChange = () => {
      if (!active || !reloadRequested.current) return;
      reloadRequested.current = false;
      // Reload only after the new worker actually controls this client. This
      // avoids mixing old HTML with newly activated static assets.
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    registerWorker().then((value) => {
      if (!active) return;
      setRegistration(value);
      const showWaiting = (worker: ServiceWorker | null) => {
        if (!active || !worker) return;
        setWaitingWorker(worker);
        setStatus("A new web version is ready. Save your work, then choose Update & reload.");
      };
      if (value.waiting && navigator.serviceWorker.controller) showWaiting(value.waiting);
      else setStatus(value.active ? "Service worker active; authenticated pages use the network." : "Service worker registered; activation is pending.");
      value.addEventListener("updatefound", () => {
        const worker = value.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) showWaiting(worker);
          else if (worker.state === "installed" && active) setStatus("The web worker is installed and will activate on the next browser launch.");
        });
      });
    }).catch(() => { if (active) setStatus("Service worker could not be registered; use the browser refresh command."); });
    return () => { active = false; navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange); };
  }, [checkReleaseMetadata]);

  async function checkUpdate() {
    setChecking(true);
    await checkReleaseMetadata();
    if (!registration) { setStatus("No active service worker registration is available to check."); setChecking(false); return; }
    try {
      await registration.update();
      if (registration.waiting && navigator.serviceWorker.controller) { setWaitingWorker(registration.waiting); setStatus("A new web version is ready. Choose Update & reload when your work is saved."); }
      else setStatus("Update check completed. No waiting web worker was reported; release metadata is shown separately below.");
    } catch { setStatus("The browser could not check for a web-worker update. Check your connection and try again."); }
    finally { setChecking(false); }
  }

  async function updateAndReload() {
    const worker = waitingWorker ?? registration?.waiting;
    if (!worker || !navigator.serviceWorker.controller) { setStatus("No waiting update is available. Check for an update first."); return; }
    setActivating(true); reloadRequested.current = true;
    setStatus("Activating the new web version; this page will reload when the new worker takes control…");
    worker.postMessage({ type: "SKIP_WAITING" });
    // If the browser does not emit controllerchange, do not pretend the update
    // succeeded. The user can retry or use a manual browser refresh.
    window.setTimeout(() => {
      if (reloadRequested.current) { reloadRequested.current = false; setActivating(false); setStatus("The browser did not confirm activation. Use Check web update again or manually refresh after saving your work."); }
    }, 10000);
  }

  if (compact) return <span className="text-[10px] text-slate-400">YCS web v{APP_VERSION}</span>;
  return <div className="rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-500"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-black text-ink">YCS web v{APP_VERSION}</span><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void checkUpdate()} disabled={checking || activating} className="inline-flex items-center gap-1 font-bold text-brand-700 disabled:opacity-50"><RefreshCw className={checking ? "h-3 w-3 animate-spin" : "h-3 w-3"} />Check web update</button>{waitingWorker && <button type="button" onClick={() => void updateAndReload()} disabled={activating} className="rounded-lg bg-brand-700 px-2 py-1 font-bold text-white disabled:opacity-50">{activating ? "Activating…" : "Update & reload"}</button>}</div></div><p className="mt-1" role="status">{status}</p>
    {releaseMessage && <p className="mt-2 border-t border-slate-200 pt-2 text-slate-500">{releaseMessage}</p>}
    {release?.updateAvailable && release.latest && <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900"><p className="font-bold">Release metadata: v{release.latest.version} (build {release.latest.buildNumber}) · rollout {release.latest.rolloutPercentage}%{release.forced ? " · forced by policy" : ""}</p><p className="mt-1 whitespace-pre-wrap">{release.latest.releaseNotes}</p>{release.latest.downloadUrl && <a href={release.latest.downloadUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-bold underline">Open the administrator-provided distribution link</a>}<p className="mt-1">This metadata does not install a native app or submit to an app store.</p></div>}
  </div>;
}

export function PwaRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void registerWorker().catch(() => undefined);
  }, []);
  return null;
}
