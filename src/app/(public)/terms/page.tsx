import type { Metadata } from "next";
import { getSettings } from "@/lib/domain/settings";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Terms and Conditions" };
export default async function TermsPage() { const { legal, company } = await getSettings(); return <article className="container-site max-w-4xl py-12 sm:py-16"><p className="text-xs font-black uppercase tracking-[.18em] text-brand-600">Legal</p><h1 className="mt-3 text-4xl font-black">Terms and Conditions</h1><p className="mt-3 text-sm text-slate-500">{company.name} · Configurable service terms</p><div className="prose-ycs mt-8 rounded-3xl border bg-white p-6 shadow-card sm:p-10"><p>{legal.terms}</p></div></article>; }
