"use client";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";

interface Toast { id: number; type: "success" | "error"; message: string; }
const ToastContext = createContext<{ notify: (message: string, type?: "success" | "error") => void }>({ notify: () => {} });
export function useToast() { return useContext(ToastContext); }
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    const id = Date.now() + Math.random(); setToasts((current) => [...current, { id, type, message }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);
  const value = useMemo(() => ({ notify }), [notify]);
  return <ToastContext.Provider value={value}>{children}<div className="pointer-events-none fixed inset-x-4 top-4 z-[100] flex flex-col items-end gap-2" aria-live="polite" aria-atomic="false">
    {toasts.map((toast) => <div key={toast.id} className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border p-4 text-sm font-medium shadow-soft ${toast.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-900"}`}>
      {toast.type === "success" ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0" />}<span className="flex-1">{toast.message}</span>
      <button aria-label="Dismiss notification" className="rounded-lg p-1 hover:bg-black/5" onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}><X className="h-4 w-4" /></button>
    </div>)}
  </div></ToastContext.Provider>;
}
