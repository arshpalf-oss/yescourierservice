import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, CircleDollarSign, FileText, WalletCards } from "lucide-react";
import { requirePageActor } from "@/lib/auth/page";
import { adminListSchema } from "@/lib/validation/schemas";
import { accountingDashboardData, listCashBookEntries } from "@/lib/domain/finance-extended";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { serialize } from "@/lib/serialize";
import { formatDate, formatMoney, titleCase } from "@/lib/utils";
import { PageHeading, Pagination } from "@/components/admin/admin-page";
import { AdminMutationForm, type AdminField } from "@/components/admin/admin-mutation-form";
import { EmptyState } from "@/components/shared/data-state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accounting" };
type GroupRow = { _id: string; count: number; total?: number; balance?: number; amount?: number };
type CashRow = { _id: string; entryNumber: string; entryDate: string; entryType: string; amount: number; paymentMode: string; reference?: string; reason: string; branch?: { name?: string; code?: string }; collection?: { collectionNumber?: string } };
export default async function AccountingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, branchId: raw.branchId || undefined, page: raw.page, limit: 25 });
  const canManage = hasPermission(actor, PERMISSIONS.financeManage) && hasPermission(actor, PERMISSIONS.ledgerManage);
  const [summary, cashRegister, branchDocs] = await Promise.all([accountingDashboardData(actor), listCashBookEntries(actor, input), listAccessibleBranches(actor)]);
  const data = serialize(summary); const cash = serialize(cashRegister); const cashRows = cash.records as unknown as CashRow[];
  const branches = serialize(branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })));
  const accounts = data.accounts as { credit: number; cod: number; creditLimit: number; codLimit: number };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const fields: AdminField[] = [
    { name: "branchId", label: "Branch", type: "select", required: true, defaultValue: actor.activeBranchId ?? branches[0]?._id, options: branches.map((branch) => ({ value: branch._id, label: `${branch.code} · ${branch.name}` })) },
    { name: "entryType", label: "Cash-book type", type: "select", required: true, defaultValue: "receipt", options: [{ value: "receipt", label: "Receipt" }, { value: "payment", label: "Payment" }] },
    { name: "amount", label: "Amount (INR)", type: "number", required: true, min: 0.01, step: 0.01 }, { name: "paymentMode", label: "Payment mode", type: "select", required: true, defaultValue: "cash", options: [{ value: "cash", label: "Cash" }, { value: "upi_manual", label: "UPI — manual reference" }, { value: "bank_manual", label: "Bank — manual reference" }] },
    { name: "entryDate", label: "Entry date", type: "date", required: true, defaultValue: today }, { name: "collectionId", label: "Linked collection ID (optional)", hint: "If linked, its amount and branch must match and it must already be collected." },
    { name: "reference", label: "Reference", hint: "Required for UPI/bank entries" }, { name: "reason", label: "Reason / audit note", type: "textarea", required: true, className: "sm:col-span-2" },
  ];
  return <div><PageHeading eyebrow="Finance · restricted" title="Accounting dashboard" description="Live account, invoice, collection and cash-book aggregates for your authorized branches. UPI and bank modes are manual records; no payment gateway is implied." actions={<><Link href="/admin/invoices" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold"><FileText className="mr-2 h-4 w-4" />Invoices</Link><Link href="/admin/credit-cod" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold"><CircleDollarSign className="mr-2 h-4 w-4" />Credit & COD</Link><Link href="/admin/ledger" className="inline-flex min-h-11 items-center rounded-xl bg-accent-600 px-4 text-sm font-bold text-white"><BookOpenCheck className="mr-2 h-4 w-4" />Customer ledger</Link></>} />
    <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
      { label: "Credit outstanding", value: accounts.credit, note: `Limit ${formatMoney(accounts.creditLimit)}`, style: "bg-amber-50 text-amber-950" },
      { label: "COD outstanding", value: accounts.cod, note: `Limit ${formatMoney(accounts.codLimit)}`, style: "bg-blue-50 text-blue-950" },
      { label: "Credit utilization", value: accounts.creditLimit > 0 ? `${Math.round(accounts.credit * 1000 / accounts.creditLimit) / 10}%` : "—", note: "Outstanding ÷ authorized limit", style: "bg-violet-50 text-violet-950" },
      { label: "COD utilization", value: accounts.codLimit > 0 ? `${Math.round(accounts.cod * 1000 / accounts.codLimit) / 10}%` : "—", note: "Outstanding ÷ authorized limit", style: "bg-emerald-50 text-emerald-950" },
    ].map((item) => <div key={item.label} className={`rounded-2xl p-5 ${item.style}`}><WalletCards className="h-5 w-5 opacity-60" /><p className="mt-4 text-xs font-bold uppercase tracking-wide opacity-70">{item.label}</p><p className="mt-1 text-2xl font-black">{typeof item.value === "number" ? formatMoney(item.value) : item.value}</p><p className="mt-2 text-xs opacity-70">{item.note}</p></div>)}</section>
    <div className="mt-6 grid gap-5 xl:grid-cols-3"><GroupCard title="Invoices by status" rows={data.invoices as GroupRow[]} value="total" secondary="balance" href="/admin/invoices" /><GroupCard title="Collections by status" rows={data.collections as GroupRow[]} value="amount" href="/admin/credit-cod" /><GroupCard title="Cash book by entry type" rows={data.cashBook as GroupRow[]} value="amount" href="/admin/accounting" /></div>
    <p className="mt-3 text-right text-[11px] text-slate-400">Aggregates generated {formatDate(data.generatedAt, true)} from current MongoDB records.</p>
    <section className="mt-8"><div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-lg font-black">Cash-book register</h2><p className="text-sm text-slate-500">Append-only receipts and payments with source-collection validation.</p></div><form action="/admin/accounting" className="flex flex-wrap gap-2"><input name="q" defaultValue={raw.q} className="field-input max-w-52" placeholder="Entry or reference" aria-label="Search cash book" /><select name="branchId" defaultValue={raw.branchId ?? ""} className="field-input max-w-52" aria-label="Filter branch"><option value="">All branches</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.code}</option>)}</select><button className="min-h-11 rounded-xl bg-ink px-4 text-sm font-bold text-white">Filter</button></form></div>
      {cashRows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Entry / date</th><th>Branch</th><th>Type / mode</th><th>Amount</th><th>Reference / reason</th></tr></thead><tbody>{cashRows.map((entry) => <tr key={entry._id}><td><p className="font-mono text-xs font-black text-brand-700">{entry.entryNumber}</p><p className="mt-1 text-xs text-slate-500">{formatDate(entry.entryDate, true)}</p></td><td className="text-xs">{entry.branch?.name}<p className="mt-1 text-slate-500">{entry.branch?.code}</p></td><td><p className="text-xs font-semibold">{titleCase(entry.entryType)}</p><p className="mt-1 text-xs text-slate-500">{titleCase(entry.paymentMode)}</p></td><td className="text-sm font-bold">{formatMoney(entry.amount)}</td><td className="max-w-64 text-xs"><p>{entry.reference || entry.collection?.collectionNumber || "—"}</p><p className="mt-1 leading-5 text-slate-500">{entry.reason}</p></td></tr>)}</tbody></table></div> : <EmptyState title="No cash-book entries" description="No entries match the current authorized branch and keyword filters." />}
      <Pagination basePath="/admin/accounting" page={cash.page} pages={cash.pages} total={cash.total} query={raw.q} parameters={{ branchId: raw.branchId }} />
    </section>
    {canManage && <AdminMutationForm title="Create cash-book entry" description="The server validates cent precision, branch scope, references and any linked collection. Entries are append-only." endpoint="/api/v1/finance/cash-book" fields={fields} submitLabel="Post cash-book entry" successMessage="Cash-book entry posted" idempotent />}
  </div>;
}

function GroupCard({ title, rows, value, secondary, href }: { title: string; rows: GroupRow[]; value: "total" | "amount"; secondary?: "balance"; href: string }) {
  return <section className="card overflow-hidden"><div className="flex items-center justify-between border-b bg-slate-50 px-5 py-4"><h2 className="font-black">{title}</h2><Link href={href} className="text-xs font-bold text-brand-700">Open →</Link></div>{rows.length ? <ul className="divide-y">{rows.map((row) => <li key={row._id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><div><p className="font-semibold">{titleCase(row._id)}</p><p className="text-xs text-slate-500">{row.count} record{row.count === 1 ? "" : "s"}{secondary && row[secondary] !== undefined ? ` · Balance ${formatMoney(row[secondary])}` : ""}</p></div><p className="whitespace-nowrap font-black">{formatMoney(row[value] ?? 0)}</p></li>)}</ul> : <EmptyState description="No records in this authorized scope." />}</section>;
}
