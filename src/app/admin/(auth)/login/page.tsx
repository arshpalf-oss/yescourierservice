import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/shared/logo";
import { LoginForm } from "@/components/admin/login-form";
import { getSessionUser, isSessionSecretConfigured } from "@/lib/auth/session";
import { SessionConfigNotice } from "@/components/shared/session-config-notice";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff Sign In" };
export default async function AdminLoginPage() {
  const user = await getSessionUser(); if (user) redirect(user.role === "delivery_rider" ? "/rider/dashboard" : "/admin/dashboard");
  return <main className="grid min-h-screen bg-canvas lg:grid-cols-[1fr_1fr]"><section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between"><div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" /><Logo light /><div className="relative max-w-lg"><p className="text-xs font-black uppercase tracking-[.2em] text-saffron-500">YCS operations control center</p><h1 className="mt-5 text-5xl font-black leading-tight">Every scan has an owner. Every action leaves a record.</h1><p className="mt-6 text-base leading-8 text-white/65">Book parcels, manage line-haul, reconcile manifests and coordinate delivery with role-based access across your assigned network.</p></div><p className="text-xs text-white/45">Authorized staff only · Secure HTTP-only cookie sessions</p></section><section className="flex items-center justify-center p-6 sm:p-12"><div className="w-full max-w-md"><div className="mb-10 lg:hidden"><Logo /></div><p className="text-xs font-black uppercase tracking-[.18em] text-teal-600">Staff portal</p><h2 className="mt-3 text-3xl font-black">Welcome back</h2><p className="mt-2 text-sm leading-6 text-slate-500">Sign in with your assigned YCS work account.</p>{isSessionSecretConfigured() ? <LoginForm /> : <SessionConfigNotice />}<div className="mt-8 rounded-2xl border bg-white p-4 text-xs leading-6 text-slate-500"><strong className="text-ink">First-time setup:</strong> configure MongoDB, SESSION_SECRET and SETUP_SECRET, then <Link className="font-bold text-teal-700" href="/admin/setup">create the initial administrator</Link>. Setup locks after one successful use. Delivery riders should use the <Link className="font-bold text-teal-700" href="/rider/login">rider portal</Link>.</div></div></section></main>;
}
