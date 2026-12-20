"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, Phone, X } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";

const links = [
  { href: "/about", label: "About" },
  { href: "/services", label: "Services" },
  { href: "/track", label: "Track" },
  { href: "/branches", label: "Branches" },
  { href: "/contact", label: "Contact" },
];

export function PublicHeader({ company }: { company: { name: string; shortName: string; phone: string; supportPhone: string; email: string } }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  return <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/95 shadow-[0_4px_20px_rgba(21,29,63,.04)] backdrop-blur-xl">
    <div className="bg-ink text-white"><div className="container-site flex min-h-9 items-center justify-between gap-4 py-1.5 text-xs">
      <p className="hidden text-white/75 sm:block">Branch-based courier operations across India</p>
      <div className="flex items-center gap-4"><a className="inline-flex items-center gap-1.5 transition-colors hover:text-accent-200" href={`tel:${company.supportPhone.replace(/\s/g, "")}`}><Phone className="h-3.5 w-3.5" />{company.supportPhone}</a><a className="hidden transition-colors hover:text-accent-200 md:inline" href={`mailto:${company.email}`}>{company.email}</a></div>
    </div></div>
    <div className="container-site flex min-h-20 items-center justify-between gap-4"><Logo shortName={company.shortName} name={company.name} />
      <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">{links.map((link) => {
        const active = pathname === link.href;
        return <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined} className={cn("rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-600 transition-all duration-200 hover:bg-brand-50 hover:text-brand-700", active && "bg-accent-50 text-accent-700 shadow-sm")}>{link.label}</Link>;
      })}</nav>
      <div className="hidden items-center gap-2 sm:flex"><Link href="/pickup-request" className="inline-flex min-h-10 items-center rounded-xl bg-accent-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-accent-700">Request pickup</Link><Link href="/admin/login" className="rounded-xl px-3 py-2 text-xs font-bold text-slate-500 transition-colors hover:bg-slate-100 hover:text-ink">Staff login</Link></div>
      <button className="rounded-xl p-2.5 transition-colors hover:bg-slate-100 lg:hidden" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="public-mobile-navigation" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
    </div>
    {open && <nav id="public-mobile-navigation" className="absolute inset-x-0 top-full max-h-[calc(100vh-7rem)] animate-popover overflow-y-auto border-b border-slate-200 bg-white p-4 shadow-soft lg:hidden" aria-label="Mobile navigation">
      {links.map((link) => <Link onClick={() => setOpen(false)} key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} className={cn("block rounded-xl px-4 py-3 font-semibold transition-colors", pathname === link.href ? "bg-accent-50 text-accent-700" : "text-slate-700 hover:bg-slate-50")}>{link.label}</Link>)}
      <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3"><Link onClick={() => setOpen(false)} href="/pickup-request" className="rounded-xl bg-accent-600 px-4 py-3 text-center text-sm font-bold text-white">Request pickup</Link><Link onClick={() => setOpen(false)} href="/admin/login" className="rounded-xl border px-4 py-3 text-center text-sm font-bold">Staff login</Link></div>
    </nav>}
  </header>;
}
