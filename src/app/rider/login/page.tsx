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
  return <main className="grid min-h-screen place-items-center bg-canvas p-5"><div className="w-full max-w-md"><div className="mb-8 text-center"><Logo href="/rider/login" /><p className="mt-6 text-xs font-black uppercase tracking-[.18em] text-teal-600">YCS rider portal</p><h1 className="mt-3 text-3xl font-black">Your assigned deliveries</h1><p className="mt-3 text-sm leading-6 text-slate-500">Sign in with your rider work account to view only your own authorized runs.</p></div><div className="card p-6 sm:p-8">{isSessionSecretConfigured() ? <LoginForm portal="rider" /> : <SessionConfigNotice />}</div><p className="mt-6 text-center text-xs text-slate-500">Not a rider? <Link href="/admin/login" className="font-bold text-teal-700">Use the staff portal →</Link></p></div></main>;
}
