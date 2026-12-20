"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowRight, CheckCircle2, KeyRound, LockKeyhole, Mail, UserRound } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { ErrorState } from "@/components/shared/data-state";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

export function InitialSetupForm() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [completedEmail, setCompletedEmail] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    setError("");
    if (String(values.get("setupSecret") ?? "").length < 32) {
      setError("Enter the complete setup secret configured on the server (at least 32 characters).");
      return;
    }
    if (password !== String(values.get("confirmPassword") ?? "")) {
      setError("The administrator passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const response = await apiRequest<{ user: { email: string } }>("/api/v1/auth/setup", {
        method: "POST",
        body: JSON.stringify({
          setupSecret: values.get("setupSecret"),
          name: values.get("name"),
          email: values.get("email"),
          password,
          confirmPassword: values.get("confirmPassword"),
        }),
      });
      form.reset();
      setCompletedEmail(response.user.email);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }

  if (completedEmail) {
    return <div className="mt-8 rounded-2xl border border-brand-200 bg-brand-50 p-6 text-brand-950" role="status"><CheckCircle2 className="h-8 w-8 text-brand-700" /><h2 className="mt-4 text-xl font-black">Administrator created</h2><p className="mt-2 text-sm leading-6">Setup is now locked. Sign in as <strong>{completedEmail}</strong> with the password you just created.</p><Link href="/admin/login" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-700 px-5 text-sm font-bold text-white">Continue to staff sign in<ArrowRight className="ml-2 h-4 w-4" /></Link></div>;
  }

  return <form onSubmit={submit} className="mt-8 space-y-5">
    {error && <ErrorState title="Setup failed" description={error} />}
    <Field label="One-time setup secret" htmlFor="setup-secret" required hint="This is the SETUP_SECRET value from the server environment, not your administrator password.">
      <div className="relative"><KeyRound className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="setup-secret" name="setupSecret" type="password" required minLength={32} maxLength={256} autoComplete="off" className="pl-10" /></div>
    </Field>
    <Field label="Your full name" htmlFor="setup-name" required>
      <div className="relative"><UserRound className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="setup-name" name="name" required minLength={2} maxLength={120} autoComplete="name" className="pl-10" placeholder="Administrator name" /></div>
    </Field>
    <Field label="Work email" htmlFor="setup-email" required>
      <div className="relative"><Mail className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="setup-email" name="email" type="email" required maxLength={160} autoComplete="username" className="pl-10" placeholder="admin@yourcompany.com" /></div>
    </Field>
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Password" htmlFor="setup-password" required hint="At least 12 characters, including a letter and a number.">
        <div className="relative"><LockKeyhole className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="setup-password" name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="pl-10" /></div>
      </Field>
      <Field label="Confirm password" htmlFor="setup-confirm-password" required>
        <div className="relative"><LockKeyhole className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="setup-confirm-password" name="confirmPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="pl-10" /></div>
      </Field>
    </div>
    <Button type="submit" size="lg" loading={loading} className="w-full">Create administrator & lock setup<ArrowRight className="h-4 w-4" /></Button>
    <p className="text-center text-xs leading-5 text-slate-500">This form works once. It creates a Super Admin and the default staff roles; it does not create public accounts.</p>
    <p className="text-center text-xs"><Link href="/admin/login" className="font-bold text-brand-700 hover:text-brand-900">Back to staff sign in</Link></p>
  </form>;
}
