"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { ErrorState } from "@/components/shared/data-state";

export function LoginForm({ portal = "admin" }: { portal?: "admin" | "rider" }) {
  const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError("");
    const values = new FormData(event.currentTarget);
    try {
      const response = await apiRequest<{ user: { role: string } }>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email: values.get("email"), password: values.get("password") }) });
      if (portal === "rider" && response.user.role !== "delivery_rider") {
        // The login endpoint has already issued a cookie; revoke it before rejecting this portal.
        await apiRequest("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
        setError("This account is not a delivery rider. Use the staff portal or contact your branch manager."); setLoading(false); return;
      }
      const requested = new URLSearchParams(window.location.search).get("next");
      const fallback = portal === "rider" ? "/rider/dashboard" : response.user.role === "delivery_rider" ? "/rider/dashboard" : "/admin/dashboard";
      const next = requested?.startsWith("/") && !requested.startsWith("//") ? requested : fallback;
      router.replace(next); router.refresh();
    } catch (reason) { setError(errorMessage(reason)); setLoading(false); }
  }
  return <form onSubmit={submit} className="mt-8 space-y-5">{error && <ErrorState title="Sign in failed" description={error} />}<Field label="Work email" htmlFor="login-email" required><div className="relative"><Mail className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="login-email" name="email" type="email" required autoComplete="username" className="pl-10" placeholder="name@ycs.example" /></div></Field><Field label="Password" htmlFor="login-password" required><div className="relative"><LockKeyhole className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" /><Input id="login-password" name="password" type="password" required minLength={8} maxLength={128} autoComplete="current-password" className="pl-10" /></div></Field><Button type="submit" size="lg" loading={loading} className="w-full">Sign in securely<ArrowRight className="h-4 w-4" /></Button><p className="text-center text-xs leading-5 text-slate-500">Sessions expire after 8 hours. Repeated failed attempts are rate-limited. Contact your administrator to reset access.</p></form>;
}
