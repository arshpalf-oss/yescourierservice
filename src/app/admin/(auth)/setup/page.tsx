import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { InitialSetupForm } from "@/components/admin/initial-setup-form";
import { ErrorState } from "@/components/shared/data-state";
import { SessionConfigNotice } from "@/components/shared/session-config-notice";
import { Logo } from "@/components/shared/logo";
import { getInitialSetupStatus } from "@/lib/domain/initial-setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Initial Staff Setup", robots: { index: false, follow: false } };

function SetupFrame({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-canvas px-4 py-10 sm:px-6"><div className="mx-auto max-w-2xl"><div className="mb-8 flex items-center justify-between"><Logo href="/admin/login" /><Link href="/rider/login" className="text-xs font-bold text-brand-700">Rider portal →</Link></div><section className="card p-6 sm:p-10"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><ShieldCheck className="h-7 w-7" /></div><p className="mt-6 text-xs font-black uppercase tracking-[.18em] text-accent-600">First-run configuration</p><h1 className="mt-3 text-3xl font-black tracking-tight">One-time staff setup</h1><p className="mt-3 text-sm leading-6 text-slate-500">Create the initial Super Admin and default staff roles. This page permanently locks after a successful setup.</p>{children}</section><p className="mt-5 text-center text-xs leading-5 text-slate-500">After setup, sign in with the new administrator account. Keep the setup secret private and remove or rotate it in the server environment.</p></div></main>;
}

export default async function InitialSetupPage() {
  let status: Awaited<ReturnType<typeof getInitialSetupStatus>>;
  try {
    status = await getInitialSetupStatus();
  } catch (error) {
    console.error("Initial setup status unavailable", error);
    return <SetupFrame><div className="mt-8"><ErrorState title="Setup status unavailable" description="The server could not check setup status. Confirm that MongoDB is connected, then reload this page." /></div><p className="mt-5 text-center text-xs"><Link href="/admin/login" className="font-bold text-brand-700">Back to staff sign in</Link></p></SetupFrame>;
  }

  if (!status.required) {
    if (!status.sessionConfigured) {
      return <SetupFrame><SessionConfigNotice /><p className="mt-5 text-center text-xs"><Link href="/admin/login" className="font-bold text-brand-700">Back to staff sign in</Link></p></SetupFrame>;
    }
    return <SetupFrame><div className="mt-8 rounded-2xl border border-brand-200 bg-brand-50 p-6 text-brand-950"><CheckCircle2 className="h-8 w-8 text-brand-700" /><h2 className="mt-4 text-xl font-black">Setup already completed</h2><p className="mt-2 text-sm leading-6">The initial administrator already exists. This setup page is locked and cannot create another administrator.</p><Link href="/admin/login" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-accent-600 px-5 text-sm font-bold text-white transition-all hover:bg-accent-700">Go to staff sign in</Link></div></SetupFrame>;
  }

  if (!status.configured || !status.sessionConfigured) {
    const missing = [!status.configured ? "SETUP_SECRET" : "", !status.sessionConfigured ? "SESSION_SECRET" : ""].filter(Boolean).join(" and ");
    return <SetupFrame><div className="mt-8"><ErrorState title="Setup configuration required" description={`Add ${missing} to the server environment. Use a unique random value of at least 32 characters for each variable, then redeploy and reload this page.`} /></div><p className="mt-5 text-center text-xs"><Link href="/admin/login" className="font-bold text-brand-700">Back to staff sign in</Link></p></SetupFrame>;
  }

  return <SetupFrame><InitialSetupForm /></SetupFrame>;
}
