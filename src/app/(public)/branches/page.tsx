import type { Metadata } from "next";
import { BranchLocator } from "@/components/public/branch-locator";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Branch Locator" };
export default function BranchesPage() {
  return <section className="min-h-[70vh] bg-canvas py-12 sm:py-16"><div className="container-site"><div className="max-w-3xl"><p className="text-xs font-black uppercase tracking-[.18em] text-brand-600">YCS network</p><h1 className="mt-3 text-4xl font-black">Find a branch or booking counter</h1><p className="mt-4 text-base leading-7 text-slate-600">Search active public locations by city, state or PIN code. Call before visiting for packaging guidance, operating hours or pickup confirmation.</p></div><div className="mt-10"><BranchLocator /></div></div></section>;
}
