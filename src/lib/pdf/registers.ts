import { PdfBuilder } from "@/lib/pdf/builder";
import type { ReportResult } from "@/lib/domain/reports";
import type { customerLedgerData } from "@/lib/domain/finance-extended";

type CustomerLedger = Awaited<ReturnType<typeof customerLedgerData>>;

function printable(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function reportToPdf(report: ReportResult): Promise<Uint8Array> {
  const pdf = await PdfBuilder.create("YCS authorized report", report.report);
  pdf.keyValue("Generated", report.generatedAt);
  pdf.keyValue("Rows in this export", report.rows.length);
  if (report.total !== undefined) pdf.keyValue("Total matching rows", report.total);
  if (report.total !== undefined && report.total > report.rows.length) pdf.text("Export truncated at 5,000 rows. Narrow the filters for a complete export.", { bold: true });
  pdf.line();
  if (!report.rows.length) pdf.text("No records matched this authorized report scope.");
  for (const [index, row] of report.rows.entries()) {
    pdf.heading(`Record ${index + 1}`);
    for (const column of report.columns) pdf.keyValue(column, printable(row[column]));
    pdf.line();
  }
  return pdf.save();
}

export async function customerLedgerPdf(data: CustomerLedger): Promise<Uint8Array> {
  const pdf = await PdfBuilder.create("CUSTOMER LEDGER", data.customer.customerCode);
  pdf.keyValue("Customer", data.customer.name); pdf.keyValue("Generated", data.generatedAt);
  pdf.heading("Authoritative account balances");
  pdf.keyValue("Credit outstanding", `INR ${data.balances.outstandingBalance.toFixed(2)}`);
  pdf.keyValue("COD outstanding", `INR ${data.balances.codOutstanding.toFixed(2)}`);
  pdf.keyValue("Credit / COD limits", `INR ${data.balances.creditLimit.toFixed(2)} / INR ${data.balances.codLimit.toFixed(2)}`);
  pdf.keyValue("Filtered debit / credit", `INR ${data.totals.debit.toFixed(2)} / INR ${data.totals.credit.toFixed(2)}`);
  if (!data.complete) pdf.text("Source history reached the 5,000-record safety cap. This PDF may not be a complete lifetime ledger.", { bold: true });
  pdf.line(); pdf.heading("Movements");
  if (!data.movements.length) pdf.text("No ledger movements matched this filter.");
  for (const movement of data.movements) {
    pdf.keyValue(`${new Date(movement.date).toISOString()} · ${movement.reference}`, `${movement.source} · ${movement.description} · ${movement.balanceField} · Debit INR ${Number(movement.debit).toFixed(2)} · Credit INR ${Number(movement.credit).toFixed(2)}`);
  }
  pdf.line(); pdf.text("This statement is generated from authorized YCS records. Manual adjustments require an audit reason; invoice, payment and COD entries originate from their source workflows.", { size: 8 });
  return pdf.save();
}
