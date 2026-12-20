"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart3, BookOpenCheck, Boxes, Building2, ChevronDown, CircleDollarSign, ClipboardList, FileText, LayoutDashboard, LogOut, Menu, PackageSearch, Route, ScanLine, Settings, ShieldCheck, Truck, Users, X } from "lucide-react";
import type { ActorContext } from "@/types/domain";
import { ROLE_LABELS } from "@/types/domain";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { cn, initials } from "@/lib/utils";
import { Logo } from "@/components/shared/logo";
import { apiRequest } from "@/components/shared/api-client";

const groups = [
  { label: "Overview", items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: PERMISSIONS.dashboard }] },
  { label: "Operations", items: [
    { href: "/admin/bookings", label: "Bookings", icon: BookOpenCheck, permission: PERMISSIONS.bookingCreate }, { href: "/admin/bookings/new", label: "New booking", icon: ClipboardList, permission: PERMISSIONS.bookingCreate },
    { href: "/admin/shipments", label: "Shipments", icon: PackageSearch, permission: PERMISSIONS.shipmentView }, { href: "/admin/scan", label: "Scan workbench", icon: ScanLine, permission: PERMISSIONS.scanShipment },
    { href: "/admin/bags", label: "Bags & containers", icon: Boxes, permission: PERMISSIONS.bagView }, { href: "/admin/manifests", label: "Manifests", icon: ClipboardList, permission: PERMISSIONS.manifestView },
    { href: "/admin/dispatch", label: "Dispatch center", icon: Truck, permission: PERMISSIONS.manifestDispatch }, { href: "/admin/delivery", label: "Delivery runs", icon: Route, permission: PERMISSIONS.deliveryView },
    { href: "/admin/returns", label: "Returns", icon: Route, permission: PERMISSIONS.returnManage }, { href: "/admin/exceptions", label: "Exceptions", icon: ShieldCheck, permission: PERMISSIONS.exceptionView },
  ] },
  { label: "Network & customers", items: [
    { href: "/admin/branches", label: "Branches", icon: Building2, permission: PERMISSIONS.networkView }, { href: "/admin/hubs", label: "Hubs", icon: Building2, permission: PERMISSIONS.networkView },
    { href: "/admin/routes", label: "Routes & regions", icon: Route, permission: PERMISSIONS.networkView }, { href: "/admin/customers", label: "Customers", icon: Users, permission: PERMISSIONS.customerView },
    { href: "/admin/credit-cod", label: "Credit, COD & cash", icon: CircleDollarSign, permission: PERMISSIONS.financeView }, { href: "/admin/invoices", label: "Invoices", icon: FileText, permission: PERMISSIONS.financeView },
  ] },
  { label: "Insights", items: [{ href: "/admin/reports", label: "Reports & CSV", icon: BarChart3, permission: PERMISSIONS.reportsView }, { href: "/admin/audit-log", label: "Audit history", icon: FileText, permission: PERMISSIONS.auditView }] },
  { label: "Administration", items: [
    { href: "/admin/users", label: "Users", icon: Users, permission: PERMISSIONS.userManage }, { href: "/admin/roles", label: "Roles & permissions", icon: ShieldCheck, permission: PERMISSIONS.roleManage },
    { href: "/admin/rate-cards", label: "Rate cards", permission: PERMISSIONS.rateCardManage, icon: CircleDollarSign }, { href: "/admin/pickup-requests", label: "Pickup requests", icon: ClipboardList, permission: PERMISSIONS.pickupManage },
    { href: "/admin/website-content", label: "Website content", icon: FileText, permission: PERMISSIONS.contentManage }, { href: "/admin/settings", label: "Settings", icon: Settings, permission: PERMISSIONS.settingsManage },
  ] },
];

export function AdminShell({ actor, branches, children }: { actor: ActorContext; branches: { _id: string; name: string; code: string }[]; children: React.ReactNode }) {
  const [open, setOpen] = useState(false); const [userOpen, setUserOpen] = useState(false); const pathname = usePathname(); const router = useRouter();
  async function logout() { try { await apiRequest("/api/v1/auth/logout", { method: "POST" }); } finally { router.replace("/admin/login"); router.refresh(); } }
  const navigation = <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-label="Admin navigation">{groups.map((group) => {
    const items = group.items.filter((item) => hasPermission(actor, item.permission)); if (!items.length) return null;
    return <div key={group.label}><p className="px-3 text-[10px] font-black uppercase tracking-[.16em] text-slate-400">{group.label}</p><div className="mt-2 space-y-1">{items.map((item) => { const active = pathname === item.href || (item.href !== "/admin/dashboard" && pathname.startsWith(`${item.href}/`)); return <Link onClick={() => setOpen(false)} key={item.href} href={item.href} className={cn("flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-colors", active ? "bg-teal-50 text-teal-800" : "text-slate-600 hover:bg-slate-100 hover:text-ink")}><item.icon className={cn("h-4 w-4", active ? "text-teal-600" : "text-slate-400")} />{item.label}{active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-teal-600" />}</Link>; })}</div></div>;
  })}</nav>;
  return <div className="min-h-screen bg-canvas">
    {open && <button className="fixed inset-0 z-40 bg-ink/40 lg:hidden" aria-label="Close navigation overlay" onClick={() => setOpen(false)} />}
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}><div className="flex h-20 items-center justify-between border-b px-5"><Logo href="/admin/dashboard" /><button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation"><X className="h-5 w-5" /></button></div>{navigation}<div className="border-t bg-slate-50 p-4 text-xs leading-5 text-slate-500"><p className="font-bold text-ink">YCS Operations</p><p>Secure cookie session · All actions audited</p></div></aside>
    <div className="lg:pl-72"><header className="sticky top-0 z-30 flex min-h-20 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8"><div className="flex items-center gap-3"><button className="rounded-xl border p-2.5 hover:bg-slate-50 lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu className="h-5 w-5" /></button><div><p className="text-xs font-semibold text-slate-400">Yes Courier Service</p><p className="mt-0.5 hidden text-sm font-bold text-ink sm:block">Operations control center</p></div></div><div className="flex items-center gap-3"><div className="hidden text-right md:block"><p className="max-w-52 truncate text-xs font-semibold text-slate-600">{branches.length ? branches.slice(0, 2).map((branch) => branch.code).join(", ") : "No branch assigned"}{branches.length > 2 ? ` +${branches.length - 2}` : ""}</p><p className="text-[11px] text-slate-400">{branches.length ? "Assigned location scope" : "Global or unassigned scope"}</p></div><div className="relative"><button onClick={() => setUserOpen(!userOpen)} className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-slate-100" aria-expanded={userOpen} aria-label="Open user menu"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-sm font-bold text-white">{initials(actor.name)}</span><span className="hidden text-left sm:block"><span className="block max-w-36 truncate text-sm font-bold">{actor.name}</span><span className="block text-[11px] text-slate-500">{ROLE_LABELS[actor.role]}</span></span><ChevronDown className="h-4 w-4 text-slate-400" /></button>{userOpen && <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl border bg-white p-3 shadow-soft"><p className="truncate px-2 text-sm font-bold">{actor.name}</p><p className="truncate px-2 text-xs text-slate-500">{actor.email}</p><p className="mx-2 my-3 border-t" /><button onClick={logout} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold text-red-700 hover:bg-red-50"><LogOut className="h-4 w-4" />Sign out securely</button></div>}</div></div></header><main className="p-4 sm:p-6 lg:p-8">{children}</main></div>
  </div>;
}
