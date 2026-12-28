"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Bell, Boxes, ChevronDown, ClipboardList, FileText, Gauge, LogOut, MapPin, Menu, PackageSearch, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Route, ScanLine, Search, Settings, Truck, Users, WalletCards, X } from "lucide-react";
import { PwaStatus } from "@/components/shared/pwa-status";
import { useAppearance } from "@/components/shared/appearance-provider";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { sortNavigationItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { LocationSwitcher, type LocationOption } from "./location-switcher";
import type { ActorContext } from "@/types/domain";

export type SessionUser = Pick<ActorContext, "name" | "email" | "role" | "permissions">;

export const OPERATIONS_LINKS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: Gauge, permission: "dashboard.view" },
  { href: "/admin/bookings", label: "Booking dashboard & search", icon: Plus, permission: "shipment.view" },
  { href: "/admin/pending-consignments", label: "Pending consignments", icon: ClipboardList, permission: "shipment.view" },
  { href: "/admin/shipments", label: "Shipment register", icon: PackageSearch, permission: "shipment.view" },
  { href: "/admin/scan", label: "Bulk scanning", icon: ScanLine, permission: "scan.bulk" },
  { href: "/admin/bags", label: "Bags & containers", icon: Boxes, permission: "bag.view" },
  { href: "/admin/manifests", label: "Manifests", icon: FileText, permission: "manifest.view" },
  { href: "/admin/dispatch", label: "Dispatch center", icon: Truck, permission: "manifest.view" },
  { href: "/admin/delivery", label: "Delivery runs", icon: Truck, permission: "delivery.view" },
  { href: "/admin/drs", label: "Blank & populated DRS", icon: FileText, permission: "delivery.view" },
  { href: "/admin/returns", label: "Returns", icon: Route, permission: "return.manage" },
  { href: "/admin/exceptions", label: "Exceptions", icon: ClipboardList, permission: "exception.view" },
  { href: "/admin/pickup-requests", label: "Pickup requests", icon: ClipboardList, permission: "pickup.manage" },
  { href: "/admin/delivery-areas", label: "Delivery areas", icon: MapPin, permission: "master.view" },
  { href: "/admin/employees", label: "Employees", icon: Users, permission: "master.view" },
  { href: "/admin/customers", label: "Customers", icon: Users, permission: "customer.view" },
  { href: "/admin/ledger", label: "Customer ledger", icon: WalletCards, permission: "ledger.view" },
  { href: "/admin/accounting", label: "Accounting", icon: WalletCards, permission: "finance.view" },
  { href: "/admin/credit-cod", label: "Credit & COD", icon: WalletCards, permission: "finance.view" },
  { href: "/admin/invoices", label: "Invoices", icon: FileText, permission: "finance.view" },
  { href: "/admin/load-intimation", label: "Load intimation", icon: Truck, permission: "load_intimation.view" },
  { href: "/admin/household-goods", label: "Household goods", icon: Boxes, permission: "household_goods.view" },
  { href: "/admin/consents", label: "Third-party consent", icon: ClipboardList, permission: "consent.view" },
  { href: "/admin/eway-bills", label: "E-Way Bills", icon: FileText, permission: "eway_bill.view" },
  { href: "/admin/reports", label: "Reports & exports", icon: FileText, permission: "reports.view" },
  { href: "/admin/branches", label: "Branches", icon: MapPin, permission: "network.view" },
  { href: "/admin/hubs", label: "Hubs", icon: MapPin, permission: "network.view" },
  { href: "/admin/routes", label: "Routes & regions", icon: Route, permission: "network.view" },
  { href: "/admin/rate-cards", label: "Rate cards", icon: WalletCards, permission: "rate_card.manage" },
  { href: "/admin/users", label: "User accounts", icon: Users, permission: "user.manage" },
  { href: "/admin/roles", label: "Roles & permissions", icon: Users, permission: "role.manage" },
  { href: "/admin/app-releases", label: "App versions", icon: RefreshCw, permission: "release.manage" },
  { href: "/admin/notifications", label: "Notifications", icon: Bell, permission: "notifications.view" },
  { href: "/admin/audit-log", label: "Audit history", icon: ClipboardList, permission: "audit.view" },
  { href: "/admin/settings", label: "Settings", icon: Settings, permission: "settings.manage" },
  { href: "/admin/website-content", label: "Website content", icon: FileText, permission: "content.manage" },
];
const allowed = (user: SessionUser | null, permission: string) => !!user && (user.permissions.includes("*") || user.permissions.includes(permission));

export function AdminShell({ actor, branches, activeBranch, children }: { actor: ActorContext; branches: LocationOption[]; activeBranch: LocationOption | null; children: React.ReactNode }) {
  const user: SessionUser = actor;
  const pathname = usePathname(); const router = useRouter();
  const { preferences, updatePreferences } = useAppearance();
  const collapsed = preferences.navigationCollapsed;
  const navigationSort = preferences.navigationSort;
  const [menu, setMenu] = useState(false); const [search, setSearch] = useState(false);
  const [notificationCount, setNotificationCount] = useState(0);
  const links = useMemo(() => sortNavigationItems(OPERATIONS_LINKS.filter((link) => allowed(user, link.permission)), navigationSort), [user, navigationSort]);
  const headerHover = "admin-header-hover";
  const headerMuted = "admin-header-muted";
  const headerBorder = "admin-header-border";
  const refreshNotifications = useCallback(async () => {
    try { const result = await apiRequest<{ unreadCount: number }>("/api/v1/notifications?read=unread&limit=1"); setNotificationCount(result.unreadCount); } catch { /* the bell still opens the durable inbox */ }
  }, []);
  useEffect(() => { void refreshNotifications(); const timer = window.setInterval(refreshNotifications, 30000); return () => window.clearInterval(timer); }, [refreshNotifications]);
  useEffect(() => { setMenu(false); setSearch(false); }, [pathname]);
  useEffect(() => { const key = (event: KeyboardEvent) => { const target = event.target as HTMLElement | null; if (event.key === "/" && !search && target?.tagName !== "INPUT" && target?.tagName !== "TEXTAREA") { event.preventDefault(); setSearch(true); } }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [search]);
  async function logout() { try { await apiRequest("/api/v1/auth/logout", { method: "POST", body: "{}" }); } finally { router.replace("/login"); router.refresh(); } }
  return <div className="min-h-screen bg-slate-100 text-slate-900">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:bg-white focus:p-3">Skip to content</a>
    <header className={cn("admin-header sticky top-0 z-[60] flex h-[var(--admin-header-height)] flex-col border-b", headerBorder)}>
      <div className="mx-auto flex h-16 w-full shrink-0 max-w-[1600px] items-center gap-3 px-4 lg:px-6">
        <button className={cn("rounded-lg p-2 lg:hidden", headerHover)} onClick={() => setMenu(!menu)} aria-label={menu ? "Close navigation" : "Open navigation"} aria-expanded={menu}><Menu size={22} /></button>
        <Link href="/admin" className="flex min-w-0 items-center gap-2 font-bold"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent-600 text-white"><Truck size={21} /></span><span className="hidden sm:inline">Yes Courier<span className={cn("block text-[10px] font-medium tracking-widest", headerMuted)}>OPERATIONS</span></span></Link>
        <button onClick={() => setSearch(true)} className="admin-header-search ml-auto flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 text-left text-sm sm:max-w-md" aria-label="Search AWB, tracking ID, branch or PIN"><Search size={17} /><span className="truncate">Search AWB, branch or PIN…</span><kbd className="admin-header-kbd ml-auto hidden rounded border px-1.5 text-[10px] md:inline">/</kbd></button>
        <Link href="/admin/scan" className="hidden h-10 items-center gap-2 rounded-lg bg-accent-600 px-3 text-sm font-semibold text-white hover:bg-accent-700 md:flex"><ScanLine size={17} /> Scan</Link>
        <Link href="/admin/notifications" onClick={() => void refreshNotifications()} className={cn("relative rounded-lg p-2.5", headerHover)} aria-label={`Notifications${notificationCount ? `, ${notificationCount} unread` : ""}`}><Bell size={20} />{notificationCount > 0 && <span className="absolute right-0 top-0 rounded-full bg-accent-600 px-1.5 text-[10px] font-bold text-white">{notificationCount > 99 ? "99+" : notificationCount}</span>}</Link>
        <div className="admin-header-user hidden items-center gap-2 border-l pl-3 lg:flex"><div className="max-w-36 truncate text-right"><p className="truncate text-sm font-medium">{user.name}</p><p className={cn("truncate text-xs capitalize", headerMuted)}>{user.role.replaceAll("_", " ")}</p></div><button onClick={logout} className={cn("rounded-lg p-2", headerMuted, headerHover)} aria-label="Log out"><LogOut size={18} /></button></div>
      </div>
      <div className={cn("flex min-h-0 flex-1 items-center border-t px-4 lg:px-6", headerBorder)}><LocationSwitcher branches={branches} activeBranch={activeBranch} /></div>
    </header>

    {menu && <button className="fixed inset-0 z-[45] bg-slate-950/60 lg:hidden" onClick={() => setMenu(false)} aria-label="Close navigation overlay" />}
    <aside id="admin-sidebar" className={cn("fixed bottom-0 left-0 top-[var(--admin-header-height)] z-50 flex w-72 flex-col overflow-y-auto overscroll-contain border-r border-slate-200 bg-white p-4 transition-[transform,width,padding] duration-200 lg:translate-x-0", collapsed ? "lg:w-20 lg:p-3" : "lg:w-72", menu ? "translate-x-0" : "-translate-x-full")}>
      <div className={cn("mb-3 flex items-center gap-2", collapsed ? "lg:flex-col" : "justify-between")}>
        <p className={cn("text-xs font-bold uppercase tracking-wider text-slate-500", collapsed && "lg:sr-only")}>Operations menu</p>
        <div className={cn("flex items-center gap-1", collapsed && "lg:flex-col")}>
          <button type="button" onClick={() => updatePreferences({ navigationCollapsed: !collapsed })} className="hidden min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-ink lg:inline-flex" aria-label={collapsed ? "Expand navigation" : "Minimize navigation"} aria-expanded={!collapsed} aria-controls="admin-operations-navigation" title={collapsed ? "Expand navigation" : "Minimize navigation"}>{collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMenu(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
      </div>
      <button type="button" onClick={() => updatePreferences({ navigationSort: navigationSort === "alpha" ? "workflow" : "alpha" })} className={cn("mb-3 flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 transition-colors hover:border-accent-400 hover:bg-accent-50 hover:text-accent-800", collapsed && "lg:justify-center lg:px-2")} aria-label={navigationSort === "alpha" ? "Use workflow navigation order" : "Sort navigation alphabetically"} aria-pressed={navigationSort === "alpha"} title={navigationSort === "alpha" ? "Sorted A–Z; switch to workflow order" : "Workflow order; sort A–Z"}>
        <ArrowUpDown className="h-4 w-4 shrink-0" /><span className={cn(collapsed && "lg:sr-only")}>{navigationSort === "alpha" ? "Sorted A–Z" : "Workflow order"}</span><span className={cn("ml-auto text-[10px] font-black uppercase tracking-wide text-slate-400", collapsed && "lg:hidden")}>{navigationSort === "alpha" ? "A–Z" : "Sort"}</span>
      </button>
      <nav id="admin-operations-navigation" aria-label="Admin navigation" className="space-y-1">{links.map(({ href, label, icon: Icon }) => { const active = pathname === href || pathname.startsWith(`${href}/`); return <Link key={href} href={href} onClick={() => setMenu(false)} title={label} aria-current={active ? "page" : undefined} className={cn("relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active ? "bg-accent-50 text-accent-800" : "text-slate-600 hover:bg-slate-100 hover:text-ink", collapsed && "lg:justify-center lg:px-2")}><Icon size={18} className="shrink-0" /><span className={cn("min-w-0 flex-1 truncate", collapsed && "lg:sr-only")}>{label}</span>{active && <span className={cn("ml-auto h-2 w-2 shrink-0 rounded-full bg-accent-600", collapsed && "lg:absolute lg:right-1 lg:top-1 lg:ml-0")} />}</Link>; })}</nav>
      <div className={cn("mt-5 border-t pt-4", collapsed && "lg:hidden")}><PwaStatus compact={collapsed} /></div>
      <button onClick={logout} className="mt-4 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-100 lg:hidden"><LogOut size={18} /> Log out</button>
    </aside>
    <div className={cn("transition-[padding] duration-200", collapsed ? "lg:pl-20" : "lg:pl-72")}><main id="main-content" className="mx-auto w-full max-w-[1600px] px-4 pb-28 pt-5 sm:px-6 lg:pb-8 lg:pt-6">{children}</main></div>
    <nav aria-label="Mobile quick access" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,.08)] backdrop-blur lg:hidden">
      <QuickLink href="/admin/dashboard" label="Home" icon={Gauge} active={pathname === "/admin/dashboard"} />
      <QuickLink href="/admin/bookings" label="Book" icon={Plus} active={pathname.startsWith("/admin/bookings")} />
      <QuickLink href="/admin/scan" label="Scan" icon={ScanLine} active={pathname.startsWith("/admin/scan")} primary />
      <QuickLink href="/admin/shipments" label="Track" icon={PackageSearch} active={pathname.startsWith("/admin/shipments")} />
      <button onClick={() => setMenu(true)} className="flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-600"><Menu size={21} />More</button>
    </nav>
    {search && <QuickSearch onClose={() => setSearch(false)} />}
  </div>;
}

function QuickLink({ href, label, icon: Icon, active, primary }: { href: string; label: string; icon: typeof Gauge; active: boolean; primary?: boolean }) {
  return <Link href={href} className={`relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${active ? "text-accent-600" : "text-slate-600"}`}><span className={primary ? "-mt-7 grid h-12 w-12 place-items-center rounded-2xl bg-accent-600 text-white shadow-lg ring-4 ring-white" : ""}><Icon size={primary ? 24 : 21} /></span>{label}</Link>;
}

type SearchResults = { shipments: { _id: string; awbNumber: string; trackingId?: string; currentStatus: string; destinationCity?: string }[]; branches: { _id: string; name: string; code: string; city: string; state: string }[]; pin?: { pinCode: string; serviceable: boolean; message: string; areas: { areaName: string; branch: { name: string; code: string }; deliveryDays?: number }[] } };
function QuickSearch({ onClose }: { onClose: () => void }) {
  const router = useRouter(); const input = useRef<HTMLInputElement>(null); const [query, setQuery] = useState(""); const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [results, setResults] = useState<SearchResults | null>(null);
  useEffect(() => { input.current?.focus(); const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [onClose]);
  async function submit(event: FormEvent) {
    event.preventDefault(); const value = query.trim(); if (value.length < 2) return setError("Enter at least 2 characters"); setLoading(true); setError(""); setResults(null);
    try {
      if (/^\d{6}$/.test(value)) { const pin = await apiRequest<NonNullable<SearchResults["pin"]>>(`/api/v1/serviceability?pinCode=${value}`); setResults({ shipments: [], branches: [], pin }); }
      else { const result = await apiRequest<SearchResults>(`/api/v1/quick-search?query=${encodeURIComponent(value)}`); if (!result.shipments.length && !result.branches.length) setError("No authorized shipments or branches matched this search."); setResults(result); }
    } catch (reason) { setError(errorMessage(reason)); } finally { setLoading(false); }
  }
  function go(href: string) { onClose(); router.push(href); }
  return <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/70 p-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Operations search" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"><form onSubmit={submit} className="flex items-center gap-2 border-b p-4"><Search className="text-slate-400" size={21} /><input ref={input} value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-lg outline-none" placeholder="AWB, tracking ID, branch, city or 6-digit PIN" aria-label="Search query" /><button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Close search"><X size={20} /></button></form>
      <div className="max-h-[65vh] overflow-y-auto p-4">{loading && <p className="py-8 text-center text-sm text-slate-500">Searching your authorized scope…</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!results && !loading && !error && <div className="py-5 text-sm text-slate-500"><p className="font-semibold text-slate-800">Find work without leaving your current screen</p><p className="mt-2">Shipment searches require shipment permission. Branch and PIN results only include your assigned operational scope.</p></div>}
        {results?.shipments.map((shipment) => <button key={shipment._id} onClick={() => go(`/admin/shipments?awb=${encodeURIComponent(shipment.awbNumber)}`)} className="mb-2 flex w-full items-center gap-3 rounded-xl border p-3 text-left hover:border-orange-400"><PackageSearch className="text-orange-500" /><span className="min-w-0 flex-1"><strong className="block truncate">{shipment.awbNumber}</strong><span className="text-xs capitalize text-slate-500">{shipment.currentStatus.replaceAll("_", " ")} · {shipment.destinationCity || "Destination not set"}</span></span><ChevronDown className="-rotate-90" size={17} /></button>)}
        {results?.branches.map((branch) => <button key={branch._id} onClick={() => go(`/admin/delivery-areas?search=${encodeURIComponent(branch.code)}`)} className="mb-2 flex w-full items-center gap-3 rounded-xl border p-3 text-left hover:border-orange-400"><MapPin className="text-orange-500" /><span><strong className="block">{branch.name} ({branch.code})</strong><span className="text-xs text-slate-500">{branch.city}, {branch.state}</span></span></button>)}
        {results?.pin && <div className="rounded-xl border p-4"><p className={`font-semibold ${results.pin.serviceable ? "text-green-700" : "text-amber-700"}`}>PIN {results.pin.pinCode}: {results.pin.serviceable ? "Serviceable" : "Not found in your scope"}</p><p className="mt-1 text-sm text-slate-600">{results.pin.message}</p>{results.pin.areas.map((area, index) => <div key={`${area.branch.code}-${index}`} className="mt-3 border-t pt-3 text-sm"><strong>{area.areaName}</strong><p className="text-slate-600">{area.branch.name} · {area.deliveryDays ? `${area.deliveryDays} delivery days` : "Delivery estimate not configured"}</p></div>)}</div>}
      </div><div className="border-t bg-slate-50 px-4 py-3 text-xs text-slate-500">Press Enter to search · Esc to close</div>
    </div>
  </div>;
}
