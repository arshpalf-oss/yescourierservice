import type { Metadata } from "next";
import { PickupForm } from "@/components/public/pickup-form";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Business Enquiry" };
export default function BusinessEnquiryPage() {
  return <section className="bg-canvas py-12 sm:py-16"><div className="container-site grid gap-10 lg:grid-cols-[.75fr_1.25fr]"><div><p className="text-xs font-black uppercase tracking-[.18em] text-brand-600">YCS for business</p><h1 className="mt-3 text-4xl font-black">Build a better shipping workflow</h1><p className="mt-5 text-base leading-8 text-slate-600">Ask about regular pickups, customer-specific rate cards, approved credit or COD, branch coverage and consolidated billing. Our team will review your requirements before enabling any account facility.</p></div><PickupForm type="business_enquiry" /></div></section>;
}
