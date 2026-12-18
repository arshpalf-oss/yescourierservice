"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, Phone, X } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";

const links = [{ href: "/about", label: "About" }, { href: "/services", label: "Services" }, { href: "/track", label: "Track" }, { href: "/branches", label: "Branches" }, { href: "/contact", label: "Contact" }];
export function PublicHeader({ company }: { company: { name: string; shortName: string; phone: string; supportPhone: string; email: string } }) {
  const [open, setOpen] = useState(false); const pathname = usePathname();
  return <header className="relative z-50 border-b border-slate-200/70 bg-white/95 backdrop-blur">
    <div className="bg-ink text-white"><div className="container-site flex min-h-9 items-center justify-between gap-4 py-1.5 text-xs"><p className="hidden text-white/75 sm:block">Branch-based courier operations across India</p><div className="flex items-center gap-4"><a className="inline-flex items-center gap-1.5 hover:text-saffron-500" href={`tel:${company.supportPhone.replace(/\s/g, "")}`}><Phone className="h-3.5 w-3.5" />{company.supportPhone}</a><a className="hidden hover:text-saffron-500 md:inline" href={`mailto:${company.email}`}>{company.email}</a></div></div></div>
    <div className="container-site flex min-h-20 items-center justify-between gap-4"><Logo shortName={company.shortName} name={company.name} />
      <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">{links.map((link) => <Link key={link.href} href={link.href} className={cn("rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-teal-50 hover:text-teal-700", pathname === link.href && "bg-teal-50 text-teal-700")}>{link.label}</Link>)}</nav>
      <div className="hidden items-center gap-2 sm:flex"><Link href="/pickup-request" className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:border-teal-500 hover:text-teal-700">Request pickup</Link><Link href="/admin/login" className="rounded-xl px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-ink">Staff login</Link></div>
      <button className="rounded-xl p-2.5 hover:bg-slate-100 lg:hidden" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
    </div>
    {open && <nav className="absolute inset-x-0 top-full border-b border-slate-200 bg-white p-4 shadow-soft lg:hidden" aria-label="Mobile navigation">{links.map((link) => <Link onClick={() => setOpen(false)} key={link.href} href={link.href} className={cn("block rounded-xl px-4 py-3 font-semibold", pathname === link.href ? "bg-teal-50 text-teal-700" : "text-slate-700")}>{link.label}</Link>)}<div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3"><Link href="/pickup-request" className="rounded-xl bg-teal-600 px-4 py-3 text-center text-sm font-bold text-white">Request pickup</Link><Link href="/admin/login" className="rounded-xl border px-4 py-3 text-center text-sm font-bold">Staff login</Link></div></nav>}
  </header>;
}
