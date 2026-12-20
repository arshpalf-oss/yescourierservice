"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { ErrorState } from "@/components/shared/data-state";
import { safeInternalPath } from "@/lib/navigation";

export function LoginForm({ portal = "admin" }: { portal?: "admin" | "rider" }) {
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      const response = await apiRequest<{ user: { role: string } }>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email: values.get("email"), password: values.get("password") }) });
      if (portal === "rider" && response.user.role !== "delivery_rider") {
        // The login endpoint has already issued a cookie; revoke it before rejecting this portal.
        await apiRequest("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
        setError("This account is not a delivery rider. Use the staff portal or contact your branch manager.");
        setLoading(false);
        return;
      }
      const requested = new URLSearchParams(window.location.search).get("next");
      const fallback = portal === "rider" ? "/rider/dashboard" : response.user.role === "delivery_rider" ? "/rider/dashboard" : "/admin/dashboard";
      router.replace(safeInternalPath(requested, fallback, window.location.origin));
      router.refresh();
    } catch (reason) { setError(errorMessage(reason)); setLoading(false); }
  }

  return <form onSubmit={submit} className="mt-8 space-y-5">
    {error && <ErrorState title="Sign in failed" description={error} />}
    <Field label="Work email" htmlFor="login-email" required><div className="relative"><Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="login-email" name="email" type="email" required autoComplete="username" className="pl-10" placeholder="name@ycs.example" /></div></Field>
    <Field label="Password" htmlFor="login-password" required><div className="relative"><LockKeyhole className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="login-password" name="password" type={showPassword ? "text" : "password"} required minLength={8} maxLength={128} autoComplete="current-password" className="pl-10 pr-12" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((current) => !current)} className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></Field>
    <Button type="submit" size="lg" loading={loading} className="group w-full">Sign in securely<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Button>
    <p className="text-center text-xs leading-5 text-slate-500">Sessions expire after 8 hours. Repeated failed attempts are rate-limited. Contact your administrator to reset access.</p>
  </form>;
}
