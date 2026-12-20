import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/shared/logo";
import { LoginForm } from "@/components/admin/login-form";
import { getSessionUser, isSessionSecretConfigured } from "@/lib/auth/session";
import { SessionConfigNotice } from "@/components/shared/session-config-notice";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rider Sign In" };

export default async function RiderLoginPage() {
  const user = await getSessionUser();
  if (user) redirect(user.role === "delivery_rider" ? "/rider/dashboard" : "/admin/dashboard");

  return <main className="relative min-h-screen overflow-hidden bg-canvas px-5 py-10 pb-28">
    <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-brand-100 blur-3xl" /><div className="absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-accent-100/70 blur-3xl" /><div className="absolute -right-40 top-1/4 h-40 w-[36rem] rotate-12 rounded-[50%] border-t-8 border-accent-500/20" />
    <div className="relative mx-auto flex min-h-[calc(100vh-10rem)] w-full max-w-md flex-col justify-center animate-fade-up"><div className="mb-8 text-center"><Logo href="/rider/login" /><p className="mt-6 text-xs font-black uppercase tracking-[.18em] text-accent-600">YCS rider portal</p><h1 className="mt-3 text-3xl font-black tracking-tight [text-wrap:balance]">Your assigned deliveries</h1><p className="mt-3 text-sm leading-6 text-slate-500">Sign in with your rider work account to view only your own authorized runs.</p></div>
      <div className="card relative overflow-hidden p-6 shadow-soft sm:p-8"><div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent-600 via-brand-600 to-accent-600" />{isSessionSecretConfigured() ? <LoginForm portal="rider" /> : <SessionConfigNotice />}</div>
      <p className="mt-6 text-center text-xs text-slate-500">Not a rider? <Link href="/admin/login" className="font-bold text-brand-700 hover:text-accent-700">Use the staff portal →</Link></p>
    </div>
  </main>;
}
