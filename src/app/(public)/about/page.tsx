import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { getSettings } from "@/lib/domain/settings";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "About YCS" };
export default async function AboutPage() {
  const { website, company } = await getSettings();
  return <><section className="bg-ink py-16 text-white sm:py-20"><div className="container-site max-w-4xl"><p className="text-xs font-black uppercase tracking-[.18em] text-accent-200">About {company.shortName}</p><h1 className="mt-4 text-4xl font-black sm:text-5xl">{website.aboutTitle}</h1><p className="mt-6 text-lg leading-8 text-white/70">{website.aboutBody}</p></div></section><section className="py-16"><div className="container-site grid gap-10 lg:grid-cols-[1fr_1.2fr]"><div><ShieldCheck className="h-10 w-10 text-brand-600" /><h2 className="mt-5 text-2xl font-black">Our chain-of-custody promise</h2><p className="mt-4 text-sm leading-7 text-slate-600">{website.networkMessage}</p><Link href="/contact" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-brand-700">Talk to our team<ArrowRight className="h-4 w-4" /></Link></div><div className="space-y-4">{website.processSteps.map((step, index) => <article key={step.title} className="card interactive-card flex gap-5 p-6"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 font-black text-brand-700">{index + 1}</span><div><h3 className="font-bold">{step.title}</h3><p className="mt-2 text-sm leading-6 text-slate-500">{step.description}</p></div></article>)}</div></div></section></>;
}
