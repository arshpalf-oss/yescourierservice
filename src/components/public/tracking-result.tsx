"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock3, MapPin, PackageSearch } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { TrackingSearch } from "@/components/public/tracking-search";
import { StatusBadge } from "@/components/shared/status-badge";
import { LoadingState } from "@/components/shared/data-state";
import { formatDate } from "@/lib/utils";
import type { PublicTracking } from "@/types/domain";

export function TrackingResult({ initialAwb }: { initialAwb: string }) {
  const [data, setData] = useState<PublicTracking | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState("");
  const load = useCallback(async (value: string) => {
    if (!value) { setData(null); return; }
    setLoading(true); setError("");
    try { const response = await apiRequest<{ tracking: PublicTracking }>(`/api/v1/public/track/${encodeURIComponent(value)}`); setData(response.tracking); }
    catch (reason) { setData(null); setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(initialAwb); }, [initialAwb, load]);
  return <div className="mx-auto max-w-4xl"><TrackingSearch key={initialAwb} initialAwb={initialAwb} compact />
    <div className="mt-8" aria-live="polite">{loading && <LoadingState label="Fetching customer-safe tracking updates…" />}
      {error && !loading && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900"><AlertCircle className="mb-3 h-7 w-7" /><h2 className="text-lg font-bold">Tracking unavailable</h2><p className="mt-2 text-sm leading-6">{error}</p><p className="mt-3 text-sm">Check the AWB on your receipt or <Link className="font-bold underline" href="/contact">contact customer support</Link>.</p></div>}
      {!loading && !error && !data && <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 px-6 py-14 text-center"><PackageSearch className="mx-auto h-12 w-12 text-brand-600" /><h2 className="mt-4 text-xl font-bold">Enter your consignment number</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">You’ll find the AWB on your YCS booking receipt and parcel label. Tracking never exposes exact addresses, staff details or internal notes.</p></div>}
      {data && !loading && <article className="overflow-hidden animate-fade-up rounded-3xl border border-slate-200 bg-white shadow-soft">
        <div className="bg-ink p-6 text-white sm:p-8"><div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-widest text-white/60">AWB / Consignment</p><h2 className="mt-2 break-all text-2xl font-black sm:text-3xl">{data.awbNumber}</h2><p className="mt-3 text-sm text-white/70">Booked {formatDate(data.bookingDate)} · Updated {formatDate(data.latestUpdate, true)}</p></div><StatusBadge status={data.status} label={data.statusLabel} className="bg-white/10 text-white ring-white/25" /></div>
          {data.city && <p className="mt-5 flex items-center gap-2 text-sm text-white/80"><MapPin className="h-4 w-4 text-accent-200" />Latest high-level location: {data.city}</p>}
          {data.estimatedDeliveryMessage && <p className="mt-3 flex items-center gap-2 text-sm text-white/80"><Clock3 className="h-4 w-4 text-accent-200" />{data.estimatedDeliveryMessage}</p>}
        </div>
        <div className="p-6 sm:p-8"><section aria-label="Customer shipment dashboard" className="mb-8"><div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-widest text-brand-600">Customer dashboard</p><h3 className="mt-1 text-lg font-black">Your shipment at a glance</h3></div><p className="text-xs text-slate-500">Customer-safe data only · no balances or exact addresses</p></div><div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[
          { label: "Current status", value: data.statusLabel },
          { label: "Latest update", value: formatDate(data.latestUpdate, true) },
          { label: "High-level location", value: data.city || "Not published" },
          { label: "Journey updates", value: String(data.timeline.length) },
        ].map((item) => <div key={item.label} className="rounded-2xl bg-slate-50 p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{item.label}</p><p className="mt-2 text-sm font-black leading-5 text-ink">{item.value}</p></div>)}</div><div className={`mt-4 rounded-2xl p-4 text-sm leading-6 ${["delivered", "returned_to_sender", "cancelled"].includes(data.status) ? "bg-emerald-50 text-emerald-900" : "bg-brand-50 text-brand-900"}`}><strong>{["delivered", "returned_to_sender", "cancelled"].includes(data.status) ? "Journey closed" : "What happens next"}:</strong> {data.status === "out_for_delivery" ? "Your parcel is with the delivery team. Keep your phone available and never share an OTP with an unverified caller." : data.status === "delivered" ? "The shipment is marked delivered. Contact support promptly if you did not receive it." : data.status === "delivery_attempt_failed" || data.status === "held_at_branch" ? "Contact the destination branch or customer support to arrange the next delivery attempt." : ["returned_to_sender", "cancelled"].includes(data.status) ? "No further delivery is scheduled for this shipment. Contact support if you need a review." : "YCS will add a customer-safe update as the parcel moves through its next custody step."}</div></section><h3 className="text-lg font-bold">Shipment journey</h3><ol className="mt-6 space-y-0">{data.timeline.map((event, index) => <li key={`${event.timestamp}-${index}`} className="relative flex gap-4 pb-7 last:pb-0">{index < data.timeline.length - 1 && <span className="absolute left-[7px] top-5 h-full w-px bg-slate-200" aria-hidden="true" />}<span className={`relative mt-1.5 h-4 w-4 shrink-0 rounded-full border-4 border-white ring-1 ${index === 0 ? "bg-brand-600 ring-brand-600" : "bg-slate-300 ring-slate-300"}`} /><div><p className="font-bold text-ink">{event.label}</p><p className="mt-1 text-sm leading-6 text-slate-500">{event.description}</p><p className="mt-1 text-xs font-medium text-slate-400">{formatDate(event.timestamp, true)}{event.city ? ` · ${event.city}` : ""}</p></div></li>)}</ol>
          {data.status === "delivered" && <p className="mt-6 flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 className="h-5 w-5" />This shipment has been marked delivered.</p>}
        </div><div className="border-t bg-slate-50 px-6 py-4 text-sm text-slate-500">Need help with this shipment? <Link href={`/contact?awb=${encodeURIComponent(data.awbNumber)}`} className="font-bold text-brand-700 underline">Contact customer support</Link>. Never share your OTP or payment credentials with a caller.</div>
      </article>}
    </div>
  </div>;
}
