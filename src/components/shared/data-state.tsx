import { AlertCircle, Inbox, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoadingState({ label = "Loading live operations data…" }: { label?: string }) {
  return <div className="flex min-h-48 items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500 shadow-card" role="status"><LoaderCircle className="h-5 w-5 animate-spin text-accent-600" /><span className="animate-pulse-soft">{label}</span></div>;
}
export function EmptyState({ title = "Nothing here yet", description, action }: { title?: string; description: string; action?: React.ReactNode }) {
  return <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center"><Inbox className="mb-3 h-9 w-9 text-slate-400" /><h3 className="font-bold text-ink">{title}</h3><p className="mt-1 max-w-md text-sm leading-6 text-slate-500">{description}</p>{action && <div className="mt-4">{action}</div>}</div>;
}
export function ErrorState({ title = "We couldn’t load this view", description, onRetry }: { title?: string; description: string; onRetry?: () => void }) {
  return <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900"><AlertCircle className="mb-2 h-6 w-6" /><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm leading-6">{description}</p>{onRetry && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}><RefreshCw className="h-4 w-4" />Try again</Button>}</div>;
}
