import type { Metadata } from "next";
import { PickupForm } from "@/components/public/pickup-form";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Request a Pickup" };
export default function PickupRequestPage() {
  return <section className="bg-canvas py-12 sm:py-16"><div className="container-site grid gap-10 lg:grid-cols-[.75fr_1.25fr]"><div><p className="text-xs font-black uppercase tracking-[.18em] text-brand-600">Pickup request</p><h1 className="mt-3 text-4xl font-black">Let’s plan your pickup</h1><p className="mt-5 text-base leading-8 text-slate-600">Share a few details and our branch team will contact you to confirm serviceability, packaging, timing and charges. Submitting this form does not create an AWB or confirm an online payment.</p><div className="mt-8 rounded-2xl border border-brand-100 bg-brand-50 p-5 text-sm leading-7 text-brand-900"><strong>Before you book:</strong><ul className="mt-2 list-disc pl-5"><li>Keep receiver address and phone number ready.</li><li>Declare contents and value accurately.</li><li>Do not tender hazardous or prohibited items.</li><li>Use the reference shown after submission when speaking to YCS.</li></ul></div></div><PickupForm /></div></section>;
}
