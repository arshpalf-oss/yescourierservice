import Link from "next/link";
import {
  ArrowRight, Building2, CheckCircle2, ChevronRight, ClipboardCheck,
  MapPin, PackageCheck, Phone, ScanLine, ShieldCheck, Truck,
} from "lucide-react";
import { getSettings } from "@/lib/domain/settings";
import { Branch } from "@/models/core";
import { connectDB } from "@/lib/db/connect";
import { TrackingSearch } from "@/components/public/tracking-search";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const settings = await getSettings();
  await connectDB();
  const branches = await Branch.find({ active: true, locationType: "branch", archivedAt: { $exists: false } }).select("city state").lean();
  const cities = [...new Set(branches.map((branch) => branch.city))];
  const website = settings.website;
  const journey = [
    { icon: ClipboardCheck, title: "Book & label", text: "Unique AWB and price snapshot", color: "bg-brand-600" },
    { icon: ScanLine, title: "Scan & line-haul", text: "Every bag, manifest and handover", color: "bg-brand-500" },
    { icon: CheckCircle2, title: "Deliver & confirm", text: "Recipient proof and safe tracking", color: "bg-accent-600" },
  ];
  const differences = [
    { icon: ShieldCheck, title: "Accountability", text: "Actor, location, time and reason recorded for important actions." },
    { icon: ScanLine, title: "Scan-first", text: "Duplicate-safe scans built for busy counters and hubs." },
    { icon: Building2, title: "Our own teams", text: "Branch, hub and rider workflows without partner hand-offs." },
    { icon: ClipboardCheck, title: "Proof & exceptions", text: "Delivery confirmation and auditable discrepancy handling." },
  ];

  return <>
    <section className="relative overflow-hidden bg-ink text-white">
      <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.5) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.5) 1px,transparent 1px)", backgroundSize: "48px 48px" }} />
      <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
      <div className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-accent-500/10 blur-3xl" />
      <div className="absolute -left-24 top-20 h-40 w-[44rem] -rotate-6 rounded-[50%] border-t-8 border-accent-500/30" aria-hidden="true" />
      <div className="container-site relative grid items-center gap-12 py-16 lg:grid-cols-[1.15fr_.85fr] lg:py-24">
        <div className="animate-fade-up">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-[11px] font-bold tracking-[.16em] text-brand-100"><span className="h-2 w-2 rounded-full bg-accent-500" />{website.heroEyebrow}</p>
          <h1 className="max-w-3xl text-4xl font-black leading-[1.08] tracking-tight [text-wrap:balance] sm:text-5xl lg:text-6xl">{website.heroTitle}</h1>
          <p className="mt-6 max-w-2xl text-base leading-8 text-white/70 sm:text-lg">{website.heroSubtitle}</p>
          <div className="mt-8 max-w-2xl"><TrackingSearch /></div>
          <p className="mt-3 text-xs text-white/50">Use the AWB on your receipt. No account or phone number required.</p>
        </div>
        <div className="relative mx-auto hidden w-full max-w-md animate-fade-up lg:block">
          <div className="absolute -inset-6 rounded-[2.5rem] border border-white/10" />
          <div className="relative rounded-4xl border border-white/15 bg-white/[0.07] p-7 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-widest text-white/55">One accountable journey</span><PackageCheck className="h-7 w-7 text-accent-200" /></div>
            <div className="mt-8 space-y-3">{journey.map((step, index) => <div key={step.title} className="relative flex items-center gap-4 rounded-2xl border border-white/10 bg-ink/60 p-4 transition-colors hover:bg-white/10">
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${step.color} text-white`}><step.icon className="h-5 w-5" /></span>
              <div><p className="font-bold">{step.title}</p><p className="mt-1 text-xs text-white/55">{step.text}</p></div>
              {index < journey.length - 1 && <span className="absolute -bottom-3 left-9 h-3 w-px bg-white/25" />}
            </div>)}</div>
            <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-white/60"><span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-400" />YCS staff at every handover</span><span className="font-mono text-white/80">AWB → POD</span></div>
          </div>
        </div>
      </div>
    </section>

    <section className="border-b bg-white"><div className="container-site grid grid-cols-2 divide-x divide-slate-200 py-7 text-center lg:grid-cols-4">
      {[["Unique AWB", "for every booking"], ["Immutable events", "for every custody change"], [`${branches.length} active`, "public branch locations"], [`${cities.length} cities`, "in the configured network"]].map(([value, label]) => <div key={label} className="px-3 py-2"><p className="text-xl font-black text-brand-700 sm:text-2xl">{value}</p><p className="mt-1 text-xs text-slate-500">{label}</p></div>)}
    </div></section>

    <section className="py-16 sm:py-24"><div className="container-site grid items-center gap-12 lg:grid-cols-2">
      <div><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">The YCS difference</p><h2 className="mt-3 text-3xl font-black tracking-tight [text-wrap:balance] sm:text-4xl">{website.aboutTitle}</h2><p className="prose-ycs mt-5">{website.aboutBody}</p><Link href="/about" className="group mt-6 inline-flex items-center gap-2 text-sm font-bold text-brand-700 hover:text-brand-900">More about our operating model<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link></div>
      <div className="grid gap-4 sm:grid-cols-2">{differences.map((item) => <div key={item.title} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-card transition-all duration-200 ease-fluent hover:-translate-y-1 hover:border-accent-200 hover:shadow-soft"><item.icon className="h-7 w-7 text-brand-600 transition-colors group-hover:text-accent-600" /><h3 className="mt-4 font-bold">{item.title}</h3><p className="mt-2 text-sm leading-6 text-slate-500">{item.text}</p></div>)}</div>
    </div></section>

    <section className="bg-brand-900 py-16 text-white sm:py-20"><div className="container-site grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-center">
      <div><p className="text-xs font-black uppercase tracking-[.18em] text-accent-200">Domestic network</p><h2 className="mt-3 text-3xl font-black [text-wrap:balance]">Local knowledge. Organized line-haul.</h2><p className="mt-5 max-w-xl text-base leading-8 text-white/70">{website.networkMessage}</p><Link href="/branches" className="group mt-6 inline-flex items-center gap-2 font-bold text-accent-200 transition-colors hover:text-white">Find your nearest branch<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link></div>
      <div className="rounded-3xl border border-white/10 bg-white/5 p-6"><div className="flex items-center gap-3 border-b border-white/10 pb-4"><MapPin className="h-6 w-6 text-accent-200" /><div><p className="font-bold">{cities.length} cities configured</p><p className="text-xs text-white/55">Live data from active YCS branch records</p></div></div><div className="mt-5 flex flex-wrap gap-2">{cities.length ? cities.slice(0, 24).map((city) => <span key={city} className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/75 transition-colors hover:bg-white/10">{city}</span>) : <p className="text-sm text-white/60">Branch locations will appear here after network setup.</p>}</div>{cities.length > 24 && <Link href="/branches" className="mt-5 inline-flex items-center text-xs font-bold text-accent-200 hover:text-white">View all {cities.length} cities<ChevronRight className="h-4 w-4" /></Link>}</div>
    </div></section>

    <section className="py-16 sm:py-24"><div className="container-site"><div className="mx-auto max-w-2xl text-center"><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">How it works</p><h2 className="mt-3 text-3xl font-black [text-wrap:balance] sm:text-4xl">From sender to recipient, without blind spots</h2></div><div className="relative mt-12 grid gap-6 md:grid-cols-3">{website.processSteps.map((step, index) => <article key={step.title} className="interactive-card relative rounded-3xl border border-slate-200 bg-white p-7 shadow-card">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-600 text-lg font-black text-white">{index + 1}</span><h3 className="mt-5 text-xl font-bold">{step.title}</h3><p className="mt-3 text-sm leading-7 text-slate-500">{step.description}</p>{index < website.processSteps.length - 1 && <ArrowRight className="absolute -right-5 top-1/2 z-10 hidden h-7 w-7 rounded-full bg-white p-1 text-accent-600 shadow-card md:block" />}
    </article>)}</div></div></section>

    <section className="bg-canvas py-16 sm:py-24"><div className="container-site"><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">Services</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">Built around your shipment</h2></div><Link href="/services" className="group inline-flex items-center gap-2 text-sm font-bold text-brand-700">Compare all services<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link></div>
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{website.services.map((service, index) => <article key={service.name} className="group rounded-3xl border border-slate-200 bg-white p-6 shadow-card transition-all duration-300 ease-fluent hover:-translate-y-1 hover:border-accent-200 hover:shadow-soft"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 transition-all duration-200 group-hover:scale-105 group-hover:bg-accent-50 group-hover:text-accent-700">{index % 2 ? <Truck className="h-6 w-6" /> : <PackageCheck className="h-6 w-6" />}</span><h3 className="mt-5 text-lg font-bold">{service.name}</h3><p className="mt-3 text-sm leading-6 text-slate-500">{service.description}</p><p className="mt-5 border-t pt-4 text-xs font-semibold leading-5 text-brand-700">{service.features}</p></article>)}</div>
    </div></section>

    <section className="py-16 sm:py-20"><div className="container-site"><div className="relative overflow-hidden rounded-4xl bg-accent-600 px-6 py-10 text-white shadow-soft sm:px-12 lg:flex lg:items-center lg:justify-between">
      <div className="absolute -right-10 -top-20 h-64 w-64 rounded-full border-[40px] border-white/15" /><div className="relative"><p className="text-xs font-black uppercase tracking-widest text-white/75">Ready when you are</p><h2 className="mt-2 text-3xl font-black [text-wrap:balance]">Book at a counter or request a pickup.</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-white/80">Our team will confirm serviceability, packaging and the correct server-calculated charges before accepting your parcel.</p></div>
      <div className="relative mt-7 flex flex-col gap-3 sm:flex-row lg:mt-0"><Link href="/pickup-request" className="group inline-flex min-h-12 items-center justify-center rounded-2xl bg-ink px-6 text-sm font-bold text-white transition-transform hover:-translate-y-0.5">Request pickup<ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" /></Link><Link href="/branches" className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-white/60 px-6 text-sm font-bold text-white transition-colors hover:bg-white/10">Find a counter</Link></div>
    </div></div></section>

    <section className="border-t bg-white py-16"><div className="container-site grid gap-10 lg:grid-cols-[.8fr_1.2fr]"><div><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">Customer care</p><h2 className="mt-3 text-3xl font-black">{website.supportTitle}</h2><p className="mt-4 text-sm leading-7 text-slate-500">{website.supportBody}</p><a href={`tel:${settings.company.supportPhone.replace(/\s/g, "")}`} className="mt-6 inline-flex items-center gap-3 rounded-2xl bg-brand-50 px-5 py-4 font-bold text-brand-800 transition-colors hover:bg-brand-100"><Phone className="h-5 w-5" />{settings.company.supportPhone}</a></div>
      <div className="divide-y divide-slate-200">{website.faqs.map((faq, index) => <details key={faq.question} className="group py-4" open={index === 0}><summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold text-ink">{faq.question}<span className="text-xl text-accent-600 transition-transform duration-200 group-open:rotate-45">+</span></summary><p className="details-content mt-3 pr-8 text-sm leading-7 text-slate-500">{faq.answer}</p></details>)}</div>
    </div></section>
  </>;
}
