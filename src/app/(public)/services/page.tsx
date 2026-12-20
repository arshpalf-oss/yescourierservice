import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { getSettings } from "@/lib/domain/settings";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Courier Services" };
export default async function ServicesPage() {
  const { website } = await getSettings();
  return <><section className="bg-canvas py-16 sm:py-20"><div className="container-site"><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">Services</p><h1 className="mt-4 max-w-3xl text-4xl font-black sm:text-5xl">Practical courier workflows for people and businesses</h1><p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">{website.heroSubtitle}</p></div></section><section className="py-16"><div className="container-site grid gap-6 md:grid-cols-2">{website.services.map((service) => <article key={service.name} className="card interactive-card p-7"><h2 className="text-2xl font-black">{service.name}</h2><p className="mt-4 text-sm leading-7 text-slate-600">{service.description}</p><p className="mt-5 flex gap-2 rounded-xl bg-brand-50 p-4 text-sm font-semibold leading-6 text-brand-800"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />{service.features}</p></article>)}</div></section><section className="border-t bg-ink py-12 text-white"><div className="container-site flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-2xl font-black">Not sure which service fits?</h2><p className="mt-2 text-sm text-white/65">Tell our team about your parcel, route and billing needs.</p></div><Link href="/business-enquiry" className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-accent-600 px-6 text-sm font-bold text-white transition-all hover:bg-accent-700">Make a business enquiry<ArrowRight className="ml-2 h-4 w-4" /></Link></div></section></>;
}
