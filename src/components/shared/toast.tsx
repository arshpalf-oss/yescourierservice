"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";
import { useAppearance } from "@/components/shared/appearance-provider";

interface Toast { id: number; type: "success" | "error"; message: string; }
const ToastContext = createContext<{ notify: (message: string, type?: "success" | "error") => void }>({ notify: () => {} });
export function useToast() { return useContext(ToastContext); }

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, number>());
  const { playSound } = useAppearance();

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-3), { id, type, message }]);
    const timer = window.setTimeout(() => {
      timers.current.delete(id);
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, type === "error" ? 8000 : 6000);
    timers.current.set(id, timer);
    playSound(type === "success" ? "success" : "error");
  }, [playSound]);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);
  return <ToastContext.Provider value={value}>{children}<div className="pointer-events-none fixed inset-x-4 top-4 z-[100] flex flex-col items-end gap-2" aria-live="polite" aria-relevant="additions removals">
    {toasts.map((toast) => <div key={toast.id} role={toast.type === "error" ? "alert" : "status"} className={`pointer-events-auto flex w-full max-w-md animate-toast-in items-start gap-3 rounded-2xl border p-4 text-sm font-medium shadow-soft ${toast.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-900"}`}>
      {toast.type === "success" ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0" />}<span className="flex-1">{toast.message}</span>
      <button aria-label="Dismiss notification" className="rounded-lg p-1 transition-colors hover:bg-black/5" onClick={() => dismiss(toast.id)}><X className="h-4 w-4" /></button>
    </div>)}
  </div></ToastContext.Provider>;
}
