import { cn, titleCase } from "@/lib/utils";

const styles: Record<string, string> = {
  delivered: "bg-emerald-100 text-emerald-800 ring-emerald-200", booked: "bg-blue-100 text-blue-800 ring-blue-200",
  out_for_delivery: "bg-violet-100 text-violet-800 ring-violet-200", assigned_for_delivery: "bg-violet-50 text-violet-700 ring-violet-200",
  dispatched: "bg-cyan-100 text-cyan-800 ring-cyan-200", return_in_transit: "bg-cyan-100 text-cyan-800 ring-cyan-200",
  delivery_attempt_failed: "bg-amber-100 text-amber-900 ring-amber-300", held_at_branch: "bg-orange-100 text-orange-900 ring-orange-200",
  return_initiated: "bg-orange-100 text-orange-900 ring-orange-200", returned_to_sender: "bg-slate-200 text-slate-800 ring-slate-300",
  cancelled: "bg-slate-200 text-slate-700 ring-slate-300", lost_or_damaged_investigation: "bg-red-100 text-red-800 ring-red-200",
  open: "bg-red-100 text-red-800 ring-red-200", active: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  draft: "bg-slate-100 text-slate-700 ring-slate-200", sealed: "bg-blue-100 text-blue-800 ring-blue-200",
  received: "bg-brand-100 text-brand-800 ring-brand-200", reconciled: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  completed: "bg-emerald-100 text-emerald-800 ring-emerald-200", failed: "bg-red-100 text-red-800 ring-red-200",
};
export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  const style = styles[status] ?? (["manifested", "bagged", "sorted", "inward_received", "received_at_transit_hub", "received_at_destination_branch", "received_at_origin_branch"].includes(status) ? "bg-brand-50 text-brand-800 ring-brand-200" : "bg-slate-100 text-slate-700 ring-slate-200");
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset transition-colors duration-200", style, className)}><span className="status-dot" aria-hidden="true" />{label ?? titleCase(status)}</span>;
}
