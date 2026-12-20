"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useOperation } from "@/components/shared/use-operation";
import { useToast } from "@/components/shared/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatMoney } from "@/lib/utils";

type Customer = { _id: string; customerCode: string; name: string };
type Shipment = { _id: string; awbNumber: string; bookingDate: string | Date; total: number; customerId: string; customerCode: string };
export function InvoiceCreateForm({ customers, shipments, enabled }: { customers: Customer[]; shipments: Shipment[]; enabled: boolean }) {
  const [customerId, setCustomerId] = useState(""); const [selected, setSelected] = useState<string[]>([]);
  const { loading, error, run } = useOperation(); const router = useRouter(); const { notify } = useToast();
  const available = useMemo(() => shipments.filter((shipment) => shipment.customerId === customerId), [customerId, shipments]);
  const total = available.filter((shipment) => selected.includes(shipment._id)).reduce((sum, shipment) => sum + shipment.total, 0);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    const response = await run<{ invoice: { invoiceNumber: string } }>("/api/v1/admin/invoices", { customerId, shipmentIds: selected, issueDate: data.get("issueDate"), dueDate: data.get("dueDate"), notes: data.get("notes") || undefined }, { idempotent: false });
    if (response) { notify(`Invoice ${response.invoice.invoiceNumber} created`); setSelected([]); setCustomerId(""); router.refresh(); }
  }
  if (!enabled) return <p className="card mt-6 border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">Invoicing is currently disabled. A settings administrator can enable it in Settings → Invoicing before new invoices are issued.</p>;
  return <form onSubmit={submit} className="card mt-6 grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><h2 className="font-black">Issue an invoice</h2><p className="mt-1 text-xs leading-5 text-slate-500">Only the latest 200 eligible credit shipments are offered. Selection is limited to the chosen customer; the transaction revalidates every shipment and prevents duplicate collection.</p></div>{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">{error}</p>}<Field label="Credit customer" htmlFor="invoice-customer" required><Select id="invoice-customer" value={customerId} onChange={(event) => { setCustomerId(event.target.value); setSelected([]); }} required><option value="">Select customer</option>{customers.map((customer) => <option key={customer._id} value={customer._id}>{customer.customerCode} · {customer.name}</option>)}</Select></Field><Field label="Issue date" htmlFor="invoice-issue" required><Input id="invoice-issue" name="issueDate" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></Field><Field label="Due date" htmlFor="invoice-due" required><Input id="invoice-due" name="dueDate" type="date" required defaultValue={new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)} /></Field><Field label="Notes (optional)" htmlFor="invoice-notes"><Textarea id="invoice-notes" name="notes" maxLength={1000} /></Field><Field label={`Eligible shipments (${available.length})`} htmlFor="invoice-shipments" required className="sm:col-span-2" hint={!customerId ? "Choose a customer first." : !available.length ? "No eligible uninvoiced credit shipments are loaded for this customer." : `Selected booking subtotal: ${formatMoney(total)}. Tax is calculated from current settings.`}><div id="invoice-shipments" className="grid max-h-72 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2">{available.map((shipment) => <label key={shipment._id} className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs"><input type="checkbox" checked={selected.includes(shipment._id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, shipment._id] : current.filter((id) => id !== shipment._id))} className="mt-0.5 h-4 w-4 accent-brand-600" /><span><strong className="font-mono">{shipment.awbNumber}</strong><br /><span className="text-slate-500">{formatMoney(shipment.total)} · {new Date(shipment.bookingDate).toLocaleDateString("en-IN")}</span></span></label>)}</div></Field><div className="sm:col-span-2"><Button type="submit" loading={loading} disabled={!customerId || !selected.length}>Issue invoice</Button></div></form>;
}
