"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export function TrackingSearch({ initialAwb = "", compact = false }: { initialAwb?: string; compact?: boolean }) {
  const [awb, setAwb] = useState(initialAwb);
  const router = useRouter();
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = awb.trim().toUpperCase();
    if (value) router.push(`/track?awb=${encodeURIComponent(value)}`);
  }
  return <form onSubmit={submit} className={cn("group w-full", compact ? "max-w-2xl" : "rounded-2xl bg-white p-2 shadow-soft transition-shadow focus-within:ring-2 focus-within:ring-accent-500/20 sm:flex sm:items-center")} role="search">
    <label htmlFor={compact ? "track-page-awb" : "hero-awb"} className="sr-only">AWB / consignment number</label>
    <div className="relative flex-1"><ScanLine className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-600" /><Input id={compact ? "track-page-awb" : "hero-awb"} value={awb} onChange={(event) => setAwb(event.target.value)} required minLength={3} maxLength={50} pattern="[A-Za-z0-9-]+" placeholder="Enter AWB, e.g. YCS-2026-00000001" className={cn("border-0 pl-12 text-base shadow-none", compact ? "border border-slate-300 bg-white" : "min-h-14")} autoComplete="off" /></div>
    <Button type="submit" size="lg" className={cn(compact ? "mt-3 w-full" : "mt-2 w-full sm:ml-2 sm:mt-0 sm:w-auto")}>Track parcel<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Button>
  </form>;
}
