"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";

export interface AdminField {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "number" | "date" | "datetime-local" | "textarea" | "json" | "select" | "checkbox" | "checkbox-group" | "hidden";
  required?: boolean;
  options?: { value: string; label: string }[];
  defaultValue?: string | number | boolean | string[];
  placeholder?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  split?: string;
  className?: string;
}

export function AdminMutationForm({ title, description, endpoint, method = "POST", fields, submitLabel = "Save changes", successMessage = "Changes saved", defaultOpen = false, idempotent = false }: {
  title: string; description?: string; endpoint: string; method?: "POST" | "PATCH" | "DELETE"; fields: AdminField[]; submitLabel?: string; successMessage?: string; defaultOpen?: boolean; idempotent?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [formError, setFormError] = useState("");
  const { loading, error, run } = useOperation();
  const router = useRouter();
  const { notify } = useToast();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.type === "hidden") { body[field.name] = String(field.defaultValue ?? ""); continue; }
      if (field.type === "checkbox") { body[field.name] = data.get(field.name) === "on"; continue; }
      if (field.type === "checkbox-group" || (field.type === "select" && Array.isArray(field.defaultValue))) {
        const values = data.getAll(field.name).map(String);
        body[field.name] = field.split ? values.flatMap((value) => value.split(field.split!)) : values;
        continue;
      }
      const value = String(data.get(field.name) ?? "");
      if (!value && !field.required) continue;
      if (field.type === "number") body[field.name] = Number(value);
      else if (field.type === "json") {
        try { body[field.name] = JSON.parse(value) as unknown; }
        catch { setFormError(`${field.label} must contain valid JSON.`); return; }
      } else if (field.split) body[field.name] = value.split(field.split).map((item) => item.trim()).filter(Boolean);
      else body[field.name] = value;
    }
    const response = await run(endpoint, body, { method, idempotent });
    if (response) { notify(successMessage); formRef.current?.reset(); setOpen(false); router.refresh(); }
  }

  const visible = fields.filter((field) => field.type !== "hidden");
  const content = <form ref={formRef} onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-2">
    {fields.filter((field) => field.type === "hidden").map((field) => <input key={field.name} type="hidden" name={field.name} value={String(field.defaultValue ?? "")} />)}
    {(formError || error) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-800 sm:col-span-2">{formError || error}</p>}
    {visible.map((field) => {
      const id = `${endpoint.replace(/[^a-zA-Z0-9]/g, "-")}-${field.name}`;
      if (field.type === "checkbox") return <label key={field.name} className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm font-semibold"><input type="checkbox" name={field.name} defaultChecked={Boolean(field.defaultValue)} className="h-4 w-4 accent-brand-600" />{field.label}</label>;
      if (field.type === "checkbox-group") return <Field key={field.name} label={field.label} htmlFor={id} required={field.required} hint={field.hint} className={field.className ?? "sm:col-span-2"}><div id={id} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">{field.options?.map((option) => <label key={option.value} className="flex items-center gap-2 text-sm"><input type="checkbox" name={field.name} value={option.value} defaultChecked={(field.defaultValue as string[] | undefined)?.includes(option.value)} className="h-4 w-4 accent-brand-600" />{option.label}</label>)}</div></Field>;
      const wide = field.type === "textarea" || field.type === "json";
      return <Field key={field.name} label={field.label} htmlFor={id} required={field.required} hint={field.hint} className={field.className ?? (wide ? "sm:col-span-2" : "")}>
        {wide ? <Textarea id={id} name={field.name} required={field.required} defaultValue={String(field.defaultValue ?? "")} placeholder={field.placeholder} className={field.type === "json" ? "min-h-44 font-mono text-xs" : undefined} /> : field.type === "select" ? <Select id={id} name={field.name} required={field.required} defaultValue={Array.isArray(field.defaultValue) ? undefined : String(field.defaultValue ?? "")} multiple={Array.isArray(field.defaultValue)}>{!Array.isArray(field.defaultValue) && <option value="">Select…</option>}{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select> : <Input id={id} name={field.name} type={field.type ?? "text"} required={field.required} defaultValue={String(field.defaultValue ?? "")} placeholder={field.placeholder} min={field.min} max={field.max} step={field.step} />}
      </Field>;
    })}
    <div className="sm:col-span-2"><Button type="submit" loading={loading} variant={method === "DELETE" ? "danger" : "default"}>{submitLabel}</Button></div>
  </form>;

  if (defaultOpen) return <section className="card mt-5 overflow-hidden"><div className="border-b bg-slate-50 px-5 py-4"><h2 className="font-black text-ink">{title}</h2>{description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}</div>{content}</section>;
  return <details className="group" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}><summary className="cursor-pointer list-none text-xs font-bold text-brand-700 hover:text-brand-900">{open ? "Close" : title}</summary>{open && <div className="card mt-3 overflow-hidden"><div className="border-b bg-slate-50 px-5 py-3"><p className="text-sm font-black">{title}</p>{description && <p className="mt-1 text-xs text-slate-500">{description}</p>}</div>{content}</div>}</details>;
}
