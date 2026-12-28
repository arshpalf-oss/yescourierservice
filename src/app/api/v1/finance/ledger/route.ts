import { NextResponse } from "next/server";
import { ledgerEntrySchema, ledgerListSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createManualLedgerEntry, listLedgerEntries } from "@/lib/domain/finance-extended";
import { rowsToCsv } from "@/lib/csv";
import { reportToPdf } from "@/lib/pdf/registers";
import { pdfResponse } from "@/lib/pdf/response";

type Loose = Record<string, any>;
const label = (value: unknown) => {
  if (!value || typeof value !== "object") return value ?? "";
  const record = value as Loose; return String(record.code ?? record.name ?? record.customerCode ?? record.entryNumber ?? record.awbNumber ?? record.invoiceNumber ?? record.collectionNumber ?? record._id ?? "");
};

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = ledgerListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const result = await listLedgerEntries(actor, input);
  if (input.format === "json") return apiJson(result, 200, requestId);
  const columns = ["entryNumber", "entryDate", "branch", "customer", "entryType", "direction", "amount", "balanceField", "balanceAfter", "reference", "reason"];
  const rows = (result.records as Loose[]).map((record) => ({ entryNumber: record.entryNumber, entryDate: record.entryDate, branch: label(record.branch), customer: label(record.customer), entryType: record.entryType, direction: record.direction,
    amount: record.amount, balanceField: record.balanceField, balanceAfter: record.balanceAfter, reference: record.reference, reason: record.reason }));
  const filename = `ycs-ledger-${new Date().toISOString().slice(0, 10)}`;
  if (input.format === "csv") return new NextResponse(rowsToCsv(columns, rows), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}.csv"`, "cache-control": "private, no-store", "x-request-id": requestId } });
  return pdfResponse(await reportToPdf({ report: "ledger-register", columns, rows, generatedAt: new Date().toISOString(), total: result.total, page: 1, pages: 1 }), `${filename}.pdf`, requestId);
});
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createManualLedgerEntry(await parseBody(request, ledgerEntrySchema), actor), requestId));
