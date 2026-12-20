import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { LoginForm } from "@/components/admin/login-form";
import { getSessionUser, isSessionSecretConfigured } from "@/lib/auth/session";
import { SessionConfigNotice } from "@/components/shared/session-config-notice";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff Sign In" };

export default async function AdminLoginPage() {
  const user = await getSessionUser();
  if (user) redirect(user.role === "delivery_rider" ? "/rider/dashboard" : "/admin/dashboard");
  const sessionConfigured = isSessionSecretConfigured();

  return <main className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_.95fr]">
    <section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.5) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.5) 1px,transparent 1px)", backgroundSize: "48px 48px" }} />
      <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-500/25 blur-3xl" /><div className="absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-accent-600/20 blur-3xl" /><div className="absolute -left-32 top-1/3 h-40 w-[40rem] -rotate-12 rounded-[50%] border-t-8 border-accent-500/30" />
      <Logo light />
      <div className="relative max-w-lg animate-fade-up"><p className="text-xs font-black uppercase tracking-[.2em] text-accent-200">YCS operations control center</p><p className="mt-5 text-5xl font-black leading-tight [text-wrap:balance]">Every scan has an owner. Every action leaves a record.</p><p className="mt-6 text-base leading-8 text-white/65">Book parcels, manage line-haul, reconcile manifests and coordinate delivery with role-based access across your assigned network.</p><ul className="mt-8 space-y-3 text-sm text-white/75">{["Role-based staff access", "Branch-scoped operations", "Auditable custody actions"].map((item) => <li key={item} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-accent-200" />{item}</li>)}</ul></div>
      <p className="relative text-xs text-white/45">Authorized staff only · Secure HTTP-only cookie sessions</p>
    </section>
    <section className="relative flex items-center justify-center overflow-hidden px-6 py-12 pb-28 sm:px-12">
      <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent-100/60 blur-3xl lg:hidden" />
      <div className="relative w-full max-w-md animate-fade-up"><div className="mb-8 lg:hidden"><Logo /></div>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft sm:p-8"><p className="text-xs font-black uppercase tracking-[.18em] text-accent-600">Staff portal</p><h1 className="mt-3 text-3xl font-black tracking-tight">Welcome back</h1><p className="mt-2 text-sm leading-6 text-slate-500">Sign in with your assigned YCS work account.</p>{sessionConfigured ? <LoginForm /> : <SessionConfigNotice />}</div>
        <div className="mt-5 rounded-2xl border bg-white/80 p-4 text-xs leading-6 text-slate-500 shadow-card"><strong className="text-ink">First-time setup:</strong> configure MongoDB, SESSION_SECRET and SETUP_SECRET, then <Link className="font-bold text-brand-700 hover:text-accent-700" href="/admin/setup">create the initial administrator</Link>. Setup locks after one successful use. Delivery riders should use the <Link className="font-bold text-brand-700 hover:text-accent-700" href="/rider/login">rider portal</Link>.</div>
      </div>
    </section>
  </main>;
}
