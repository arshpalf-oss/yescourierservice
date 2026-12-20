"use client";
import { FormEvent, useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { apiRequest, errorMessage } from "@/components/shared/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { ErrorState } from "@/components/shared/data-state";

export function PickupForm({ type = "pickup" }: { type?: "pickup" | "business_enquiry" }) {
  const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [result, setResult] = useState<{ reference: string; message: string } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError(""); setResult(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
    try { const response = await apiRequest<{ reference: string; message: string }>("/api/v1/public/pickup-requests", { method: "POST", body: JSON.stringify({ ...payload, type }) }); setResult(response); formElement.reset(); }
    catch (reason) { setError(errorMessage(reason)); } finally { setLoading(false); }
  }
  if (result) return <div className="card p-8 text-center" role="status"><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" /><h2 className="mt-4 text-2xl font-bold">Request received</h2><p className="mt-3 text-sm leading-6 text-slate-600">{result.message}</p><p className="mx-auto mt-5 w-fit rounded-xl bg-brand-50 px-5 py-3 font-mono text-lg font-black text-brand-800">{result.reference}</p><p className="mt-3 text-xs text-slate-500">Keep this reference for your conversation with YCS.</p><Button variant="outline" className="mt-6" onClick={() => setResult(null)}>Submit another request</Button></div>;
  return <form onSubmit={submit} className="card grid gap-5 p-6 sm:grid-cols-2 sm:p-8">
    {error && <div className="sm:col-span-2"><ErrorState title="Request not submitted" description={error} /></div>}
    <Field label="Your name" htmlFor="request-name" required><Input id="request-name" name="name" required minLength={2} maxLength={120} autoComplete="name" /></Field>
    <Field label="Mobile number" htmlFor="request-mobile" required><Input id="request-mobile" name="mobile" required type="tel" autoComplete="tel" placeholder="10-digit mobile number" /></Field>
    <Field label="Email (optional)" htmlFor="request-email"><Input id="request-email" name="email" type="email" autoComplete="email" /></Field>
    <Field label={type === "pickup" ? "Company (optional)" : "Company / business"} htmlFor="request-company" required={type === "business_enquiry"}><Input id="request-company" name="company" required={type === "business_enquiry"} autoComplete="organization" /></Field>
    <Field label="City" htmlFor="request-city" required><Input id="request-city" name="city" required autoComplete="address-level2" /></Field>
    <Field label="State" htmlFor="request-state" required><Input id="request-state" name="state" required autoComplete="address-level1" /></Field>
    <Field label="PIN code" htmlFor="request-pin" required><Input id="request-pin" name="pinCode" required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="postal-code" onInput={(e) => { e.currentTarget.value = e.currentTarget.value.replace(/\D/g, ""); }} /></Field>
    <Field label="Preferred date (optional)" htmlFor="request-date"><Input id="request-date" name="preferredDate" type="date" min={new Date().toISOString().slice(0, 10)} /></Field>
    <Field label={type === "pickup" ? "Pickup address (optional at enquiry stage)" : "Business address (optional)"} htmlFor="request-address" className="sm:col-span-2"><Textarea id="request-address" name="pickupAddress" maxLength={500} autoComplete="street-address" /></Field>
    <Field label={type === "pickup" ? "Parcel details (optional)" : "What does your business need?"} htmlFor="request-details" className="sm:col-span-2"><Textarea id="request-details" name="parcelDescription" maxLength={1000} placeholder={type === "pickup" ? "Approximate pieces, weight and contents" : "Shipping cities, monthly volume, COD or credit requirements"} /></Field>
    <div className="absolute -left-[10000px]" aria-hidden="true"><label htmlFor="request-website">Website</label><input id="request-website" name="website" tabIndex={-1} autoComplete="off" /></div>
    <div className="sm:col-span-2"><Button type="submit" size="lg" loading={loading} className="w-full"><Send className="h-4 w-4" />{type === "pickup" ? "Submit pickup request" : "Send business enquiry"}</Button><p className="mt-3 text-center text-xs leading-5 text-slate-500">By submitting, you agree that YCS may contact you about this request. Do not include prohibited or hazardous items.</p></div>
  </form>;
}
