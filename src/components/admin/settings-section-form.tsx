"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";

function inputName(path: string[]) { return path.join("."); }

function Fields({ value, path }: { value: unknown; path: string[] }) {
  if (Array.isArray(value)) return <Field label={path.at(-1) ?? "Items"} htmlFor={inputName(path)} hint="Edit this list as JSON. The server validates every item before saving." className="sm:col-span-2"><Textarea id={inputName(path)} name={inputName(path)} defaultValue={JSON.stringify(value, null, 2)} className="min-h-44 font-mono text-xs" /></Field>;
  if (value && typeof value === "object") return <fieldset className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:col-span-2 sm:grid-cols-2"><legend className="px-2 text-xs font-black uppercase tracking-wide text-slate-500">{path.at(-1)}</legend>{Object.entries(value).map(([key, child]) => <Fields key={key} value={child} path={[...path, key]} />)}</fieldset>;
  if (typeof value === "boolean") return <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm font-semibold capitalize transition-colors hover:bg-slate-50"><input type="checkbox" name={inputName(path)} defaultChecked={value} className="h-4 w-4 accent-accent-600" />{path.at(-1)}</label>;
  const number = typeof value === "number";
  const long = typeof value === "string" && value.length > 100;
  return <Field label={path.at(-1) ?? "Value"} htmlFor={inputName(path)} className={long ? "sm:col-span-2" : ""}>{long ? <Textarea id={inputName(path)} name={inputName(path)} defaultValue={String(value ?? "")} className="min-h-28" /> : <Input id={inputName(path)} name={inputName(path)} type={number ? "number" : "text"} step={number ? "any" : undefined} defaultValue={String(value ?? "")} />}</Field>;
}

function collect(value: unknown, path: string[], data: FormData): unknown {
  if (Array.isArray(value)) { const raw = String(data.get(inputName(path)) ?? "[]"); return JSON.parse(raw) as unknown; }
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, collect(child, [...path, key], data)]));
  if (typeof value === "boolean") return data.get(inputName(path)) === "on";
  if (typeof value === "number") return Number(data.get(inputName(path)));
  return String(data.get(inputName(path)) ?? "");
}

export function SettingsSectionForm({ section, value, title, description }: { section: string; value: unknown; title: string; description: string }) {
  const [jsonError, setJsonError] = useState("");
  const { loading, error, run } = useOperation();
  const router = useRouter();
  const { notify } = useToast();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJsonError("");
    const data = new FormData(event.currentTarget);
    let parsed: unknown;
    try { parsed = collect(value, [], data); }
    catch { setJsonError("One of the JSON lists is invalid. Correct the JSON and try again."); return; }
    const response = await run("/api/v1/admin/settings", { key: section, value: parsed, reason: String(data.get("reason") ?? "") }, { method: "PATCH", idempotent: false });
    if (response) { notify(`${title} updated`); router.refresh(); }
  }

  return <details className="card group overflow-hidden">
    <summary className="flex cursor-pointer list-none items-start justify-between gap-4 p-5 transition-colors hover:bg-slate-50/70"><span><span className="font-black text-ink">{title}</span><p className="mt-1 text-sm leading-6 text-slate-500">{description}</p><span className="mt-3 inline-block text-xs font-bold text-accent-700 group-open:hidden">Edit section</span><span className="mt-3 hidden text-xs font-bold text-brand-700 group-open:inline">Close section</span></span><ChevronDown className="mt-1 h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180" /></summary>
    <form onSubmit={submit} className="details-content grid gap-4 border-t bg-slate-50/50 p-5 sm:grid-cols-2"><Fields value={value} path={[]} />{(jsonError || error) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">{jsonError || error}</p>}<Field label="Audit reason" htmlFor={`${section}-reason`} required className="sm:col-span-2" hint="Explain why this configuration is changing; the reason is stored in the audit log."><Textarea id={`${section}-reason`} name="reason" required minLength={5} maxLength={1000} /></Field><div className="sm:col-span-2"><Button type="submit" loading={loading}>Save {title.toLowerCase()}</Button></div></form>
  </details>;
}
