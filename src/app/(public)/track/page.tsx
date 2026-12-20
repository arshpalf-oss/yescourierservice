import type { Metadata } from "next";
import { TrackingResult } from "@/components/public/tracking-result";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Track Your Parcel" };
export default async function TrackPage({ searchParams }: { searchParams: Promise<{ awb?: string }> }) {
  const { awb = "" } = await searchParams;
  const safeAwb = /^[a-zA-Z0-9-]{0,50}$/.test(awb) ? awb.toUpperCase() : "";
  return <section className="min-h-[70vh] bg-canvas py-12 sm:py-16"><div className="container-site"><div className="mx-auto mb-10 max-w-3xl text-center"><p className="text-xs font-black uppercase tracking-[.18em] text-brand-600">Public shipment tracking</p><h1 className="mt-3 text-4xl font-black">Where is my parcel?</h1><p className="mt-4 text-sm leading-7 text-slate-500">Enter your AWB for customer-safe status updates. Exact addresses, financial details, staff information and internal notes are never shown.</p></div><TrackingResult initialAwb={safeAwb} /></div></section>;
}
