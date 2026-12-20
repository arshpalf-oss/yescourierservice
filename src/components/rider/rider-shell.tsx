"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { LayoutDashboard, LoaderCircle, LogOut } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { apiRequest } from "@/components/shared/api-client";
import { initials } from "@/lib/utils";

export function RiderShell({ name, email, branches, children }: { name: string; email: string; branches: string[]; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try { await apiRequest("/api/v1/auth/logout", { method: "POST" }); }
    finally { router.replace("/rider/login"); router.refresh(); }
  }
  return <div className="min-h-screen bg-canvas">
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex min-h-20 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6"><Logo href="/rider/dashboard" /><div className="flex items-center gap-2 sm:gap-4">
        <div className="hidden text-right sm:block"><p className="max-w-52 truncate text-sm font-bold">{name}</p><p className="text-xs text-slate-500">{branches.length ? branches.join(", ") : "No active branch assigned"}</p></div>
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-700 to-ink text-sm font-bold text-white" aria-label={name}>{initials(name)}</span>
        <button onClick={logout} disabled={loggingOut} className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-xs font-bold text-slate-600 transition-all hover:border-accent-200 hover:text-accent-700 disabled:opacity-60">{loggingOut ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}<span className="hidden sm:inline">Sign out</span></button>
      </div></div>
    </header>
    <nav className="border-b bg-white" aria-label="Rider navigation"><div className="mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto px-4 py-3 sm:px-6">
      <Link href="/rider/dashboard" aria-current={pathname.startsWith("/rider/") ? "page" : undefined} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-accent-50 px-4 text-sm font-bold text-accent-800 shadow-sm transition-colors"><LayoutDashboard className="h-4 w-4 text-accent-600" />My runs</Link>
      <span className="ml-auto hidden text-xs font-medium text-slate-400 sm:inline">Authorized assignments only</span>
    </div></nav>
    <main className="admin-main mx-auto max-w-6xl pb-24">{children}</main>
    <footer className="mx-auto max-w-6xl px-4 pb-24 pt-4 text-center text-xs leading-5 text-slate-400"><p className="truncate">{email}</p><p className="mt-1">Secure rider session · Every custody and delivery action is audited</p></footer>
  </div>;
}
