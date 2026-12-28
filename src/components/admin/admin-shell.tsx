"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BarChart3, BookOpenCheck, Boxes, Building2, ChevronDown, CircleDollarSign,
  ClipboardList, FileText, LayoutDashboard, LoaderCircle, LogOut, Menu,
  PackageSearch, Route, ScanLine, Settings, ShieldCheck, Truck, Users, X,
} from "lucide-react";
import type { ActorContext } from "@/types/domain";
import { ROLE_LABELS } from "@/types/domain";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { cn, initials } from "@/lib/utils";
import { Logo } from "@/components/shared/logo";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { LocationSwitcher, type LocationOption } from "@/components/admin/location-switcher";
import { NotificationCenter } from "@/components/admin/notification-center";
import { PwaStatus } from "@/components/shared/pwa-status";

const groups = [
  { label: "Overview", items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: PERMISSIONS.dashboard }] },
  { label: "Operations", items: [
    { href: "/admin/bookings", label: "Bookings", icon: BookOpenCheck, permission: PERMISSIONS.bookingCreate },
    { href: "/admin/bookings/new", label: "New booking", icon: ClipboardList, permission: PERMISSIONS.bookingCreate },
    { href: "/admin/shipments", label: "Shipments", icon: PackageSearch, permission: PERMISSIONS.shipmentView },
    { href: "/admin/scan", label: "Scan workbench", icon: ScanLine, permission: PERMISSIONS.scanShipment },
    { href: "/admin/bags", label: "Bags & containers", icon: Boxes, permission: PERMISSIONS.bagView },
    { href: "/admin/manifests", label: "Manifests", icon: ClipboardList, permission: PERMISSIONS.manifestView },
    { href: "/admin/dispatch", label: "Dispatch center", icon: Truck, permission: PERMISSIONS.manifestDispatch },
    { href: "/admin/delivery", label: "Delivery runs", icon: Route, permission: PERMISSIONS.deliveryView },
    { href: "/admin/returns", label: "Returns", icon: Route, permission: PERMISSIONS.returnManage },
    { href: "/admin/exceptions", label: "Exceptions", icon: ShieldCheck, permission: PERMISSIONS.exceptionView },
  ] },
  { label: "Network & customers", items: [
    { href: "/admin/branches", label: "Branches", icon: Building2, permission: PERMISSIONS.networkView },
    { href: "/admin/hubs", label: "Hubs", icon: Building2, permission: PERMISSIONS.networkView },
    { href: "/admin/routes", label: "Routes & regions", icon: Route, permission: PERMISSIONS.networkView },
    { href: "/admin/customers", label: "Customers", icon: Users, permission: PERMISSIONS.customerView },
    { href: "/admin/credit-cod", label: "Credit, COD & cash", icon: CircleDollarSign, permission: PERMISSIONS.financeView },
    { href: "/admin/invoices", label: "Invoices", icon: FileText, permission: PERMISSIONS.financeView },
  ] },
  { label: "Insights", items: [
    { href: "/admin/reports", label: "Reports & CSV", icon: BarChart3, permission: PERMISSIONS.reportsView },
    { href: "/admin/audit-log", label: "Audit history", icon: FileText, permission: PERMISSIONS.auditView },
  ] },
  { label: "Administration", items: [
    { href: "/admin/users", label: "Users", icon: Users, permission: PERMISSIONS.userManage },
    { href: "/admin/roles", label: "Roles & permissions", icon: ShieldCheck, permission: PERMISSIONS.roleManage },
    { href: "/admin/rate-cards", label: "Rate cards", permission: PERMISSIONS.rateCardManage, icon: CircleDollarSign },
    { href: "/admin/pickup-requests", label: "Pickup requests", icon: ClipboardList, permission: PERMISSIONS.pickupManage },
    { href: "/admin/website-content", label: "Website content", icon: FileText, permission: PERMISSIONS.contentManage },
    { href: "/admin/settings", label: "Settings", icon: Settings, permission: PERMISSIONS.settingsManage },
  ] },
];

export function AdminShell({ actor, branches, activeBranch, children }: { actor: ActorContext; branches: LocationOption[]; activeBranch: LocationOption | null; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const userMenuRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => { setOpen(false); setUserOpen(false); setConfirmLogout(false); setLogoutError(""); }, [pathname]);
  useEffect(() => {
    if (!open && !userOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); setUserOpen(false); }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (userOpen && event.target instanceof Node && !userMenuRef.current?.contains(event.target)) setUserOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => { document.removeEventListener("keydown", onKeyDown); document.removeEventListener("pointerdown", onPointerDown); };
  }, [open, userOpen]);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true); setLogoutError("");
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST", body: JSON.stringify({}) });
      router.replace("/admin/login"); router.refresh();
    } catch (cause) { setLogoutError(errorMessage(cause)); setLoggingOut(false); }
  }

  const visibleItems = groups.flatMap((group) => group.items.filter((item) => hasPermission(actor, item.permission)));
  const activeHref = visibleItems
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const navigation = <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-label="Admin navigation">{groups.map((group) => {
    const items = group.items.filter((item) => hasPermission(actor, item.permission));
    if (!items.length) return null;
    return <div key={group.label}>
      <p className="px-3 text-[10px] font-black uppercase tracking-[.16em] text-slate-400">{group.label}</p>
      <div className="mt-2 space-y-1">{items.map((item) => {
        const active = item.href === activeHref;
        return <Link
          onClick={() => setOpen(false)}
          key={item.href}
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={cn("relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-200 ease-fluent", active ? "bg-accent-50 text-accent-800 shadow-sm" : "text-slate-600 hover:translate-x-0.5 hover:bg-slate-100 hover:text-ink")}
        >
          {active && <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-accent-600" aria-hidden="true" />}
          <item.icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? "text-accent-600" : "text-slate-400")} />
          <span>{item.label}</span>
        </Link>;
      })}</div>
    </div>;
  })}</nav>;

  return <div className="min-h-screen bg-canvas">
    {open && <button className="fixed inset-0 z-40 animate-fade-in bg-ink/45 backdrop-blur-sm lg:hidden" aria-label="Close navigation overlay" onClick={() => setOpen(false)} />}
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform duration-300 ease-fluent lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
      <div className="flex h-20 items-center justify-between border-b px-5"><Logo href="/admin/dashboard" /><button className="rounded-lg p-2 transition-colors hover:bg-slate-100 lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation"><X className="h-5 w-5" /></button></div>
      {navigation}
      <div className="border-t bg-slate-50 p-4 text-xs leading-5 text-slate-500"><p className="flex items-center gap-2 font-bold text-ink"><span className="h-2 w-2 rounded-full bg-accent-500" />YCS Operations</p><p className="mt-1">Secure cookie session · All actions audited</p><div className="mt-2"><PwaStatus compact /></div></div>
    </aside>
    <div className="lg:pl-72">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
        <div className="flex min-h-20 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3"><button className="rounded-xl border p-2.5 transition-colors hover:bg-slate-50 lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}><Menu className="h-5 w-5" /></button><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-400">Yes Courier Service</p><p className="mt-0.5 hidden text-sm font-bold text-ink sm:block">Operations control center</p></div></div>
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden xl:block"><LocationSwitcher branches={branches} activeBranch={activeBranch} /></div>
            <NotificationCenter />
            <div className="relative" ref={userMenuRef}>
              <button onClick={() => { setUserOpen(!userOpen); setConfirmLogout(false); }} className="flex items-center gap-2 rounded-xl p-1.5 transition-colors hover:bg-slate-100" aria-expanded={userOpen} aria-haspopup="true" aria-label="Open user menu">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-700 to-ink text-sm font-bold text-white">{initials(actor.name)}</span>
                <span className="hidden text-left sm:block"><span className="block max-w-36 truncate text-sm font-bold">{actor.name}</span><span className="block text-[11px] text-slate-500">{ROLE_LABELS[actor.role]}</span></span>
                <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform duration-200", userOpen && "rotate-180")} />
              </button>
              {userOpen && <div className="absolute right-0 top-full mt-2 w-72 animate-popover rounded-2xl border bg-white p-3 shadow-soft">
                <p className="truncate px-2 text-sm font-bold">{actor.name}</p><p className="truncate px-2 text-xs text-slate-500">{actor.email}</p><p className="mx-2 my-3 border-t" />
                <div className="xl:hidden"><LocationSwitcher branches={branches} activeBranch={activeBranch} /></div>
                <div className="mt-3"><PwaStatus /></div>
                {!confirmLogout ? <button onClick={() => setConfirmLogout(true)} className="mt-3 flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50"><LogOut className="h-4 w-4" />Sign out securely</button> : <div className="mt-3 rounded-xl border border-red-100 bg-red-50 p-3"><p className="text-xs font-bold leading-5 text-red-900">Confirm sign out of this browser session?</p><div className="mt-3 flex gap-2"><button onClick={() => void logout()} disabled={loggingOut} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-red-700 px-3 text-xs font-bold text-white disabled:opacity-60">{loggingOut && <LoaderCircle className="h-4 w-4 animate-spin" />}Yes, sign out</button><button onClick={() => setConfirmLogout(false)} className="min-h-10 rounded-lg border bg-white px-3 text-xs font-bold">Cancel</button></div></div>}
                {logoutError && <p role="alert" className="mt-2 text-xs leading-5 text-red-700">{logoutError}</p>}
              </div>}
            </div>
          </div>
        </div>
        <div className="pb-3 xl:hidden"><LocationSwitcher branches={branches} activeBranch={activeBranch} /></div>
      </header>
      <main className="admin-main pb-24">{children}</main>
    </div>
  </div>;
}
