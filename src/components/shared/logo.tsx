import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ href = "/", light = false, shortName = "YCS", name = "Yes Courier Service", className }: { href?: string; light?: boolean; shortName?: string; name?: string; className?: string }) {
  return <Link href={href} className={cn("inline-flex items-center gap-2.5 rounded-lg", className)} aria-label={`${name} home`}>
    <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", light ? "bg-white text-teal-700" : "bg-teal-600 text-white")}><PackageCheck className="h-6 w-6" aria-hidden="true" /></span>
    <span className="leading-none"><span className={cn("block text-xl font-black tracking-tight", light ? "text-white" : "text-ink")}>{shortName}<span className="text-saffron-500">.</span></span><span className={cn("mt-1 hidden text-[10px] font-semibold uppercase tracking-wider sm:block", light ? "text-white/70" : "text-slate-500")}>{name}</span></span>
  </Link>;
}
