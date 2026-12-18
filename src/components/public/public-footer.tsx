import Link from "next/link";
import { Mail, MapPin, Phone } from "lucide-react";
import { Logo } from "@/components/shared/logo";

export function PublicFooter({ company }: { company: { name: string; shortName: string; tagline: string; address: string; supportPhone: string; email: string } }) {
  return <footer className="bg-ink text-white"><div className="container-site grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-4">
    <div><Logo light shortName={company.shortName} name={company.name} /><p className="mt-5 max-w-xs text-sm leading-6 text-white/65">{company.tagline}</p></div>
    <div><h2 className="text-sm font-bold uppercase tracking-wider text-saffron-500">Explore</h2><ul className="mt-4 space-y-3 text-sm text-white/75"><li><Link href="/about">About YCS</Link></li><li><Link href="/services">Services</Link></li><li><Link href="/track">Track a parcel</Link></li><li><Link href="/branches">Branch locator</Link></li><li><Link href="/business-enquiry">Business enquiry</Link></li></ul></div>
    <div><h2 className="text-sm font-bold uppercase tracking-wider text-saffron-500">Support</h2><ul className="mt-4 space-y-3 text-sm text-white/75"><li><Link href="/pickup-request">Request a pickup</Link></li><li><Link href="/contact">Contact customer care</Link></li><li><Link href="/privacy">Privacy policy</Link></li><li><Link href="/terms">Terms & conditions</Link></li><li><Link href="/admin/login">Staff portal</Link></li></ul></div>
    <div><h2 className="text-sm font-bold uppercase tracking-wider text-saffron-500">Registered office</h2><ul className="mt-4 space-y-4 text-sm leading-6 text-white/75"><li className="flex gap-2"><MapPin className="mt-1 h-4 w-4 shrink-0 text-saffron-500" />{company.address}</li><li><a href={`tel:${company.supportPhone.replace(/\s/g, "")}`} className="flex gap-2"><Phone className="h-4 w-4 text-saffron-500" />{company.supportPhone}</a></li><li><a href={`mailto:${company.email}`} className="flex gap-2 break-all"><Mail className="h-4 w-4 shrink-0 text-saffron-500" />{company.email}</a></li></ul></div>
  </div><div className="border-t border-white/10"><div className="container-site flex flex-col gap-2 py-5 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between"><p>© {new Date().getFullYear()} {company.name}. All rights reserved.</p><p>Chain of custody · Secure operations · Customer-first delivery</p></div></div></footer>;
}
