"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutDashboard, LogOut, PackageCheck } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { apiRequest } from "@/components/shared/api-client";
import { initials } from "@/lib/utils";

export function RiderShell({ name, email, branches, children }: { name: string; email: string; branches: string[]; children: React.ReactNode }) {
  const router = useRouter();
  async function logout() {
    try { await apiRequest("/api/v1/auth/logout", { method: "POST" }); } finally { router.replace("/rider/login"); router.refresh(); }
  }
  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-20 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6"><Logo href="/rider/dashboard" /><div className="flex items-center gap-2 sm:gap-4"><div className="hidden text-right sm:block"><p className="max-w-52 truncate text-sm font-bold">{name}</p><p className="text-xs text-slate-500">{branches.length ? branches.join(", ") : "No active branch assigned"}</p></div><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-sm font-bold text-white" aria-label={name}>{initials(name)}</span><button onClick={logout} className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-xs font-bold text-slate-600 hover:border-red-300 hover:text-red-700"><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Sign out</span></button></div></div>
      </header>
      <nav className="border-b bg-white" aria-label="Rider navigation"><div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-3 sm:px-6"><Link href="/rider/dashboard" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-50 px-4 text-sm font-bold text-teal-800"><LayoutDashboard className="h-4 w-4" />My runs</Link><span className="inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-slate-500"><PackageCheck className="h-4 w-4" />Assigned deliveries</span></div></nav>
      <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-8 pt-4 text-center text-xs leading-5 text-slate-400"><p className="truncate">{email}</p><p className="mt-1">Secure rider session · Every custody and delivery action is audited</p></footer>
    </div>
  );
}
