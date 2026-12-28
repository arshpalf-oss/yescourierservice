import { NextResponse } from "next/server";
import { ledgerListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { customerLedgerData } from "@/lib/domain/finance-extended";
import { rowsToCsv } from "@/lib/csv";
import { customerLedgerPdf } from "@/lib/pdf/registers";
import { pdfResponse } from "@/lib/pdf/response";

export const GET = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = ledgerListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const result = await customerLedgerData(actor, id, input);
  if (input.format === "json") return apiJson(result, 200, requestId);
  const filename = `ycs-ledger-${result.customer.customerCode}-${new Date().toISOString().slice(0, 10)}`;
  if (input.format === "pdf") return pdfResponse(await customerLedgerPdf(result), `${filename}.pdf`, requestId);
  const columns = ["date", "type", "reference", "description", "source", "balanceField", "debit", "credit"];
  const rows = result.movements.map((movement) => ({ date: movement.date, type: movement.type, reference: movement.reference, description: movement.description, source: movement.source, balanceField: movement.balanceField, debit: movement.debit, credit: movement.credit }));
  return new NextResponse(rowsToCsv(columns, rows), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}.csv"`, "cache-control": "private, no-store", "x-request-id": requestId, "x-ledger-complete": String(result.complete) } });
});
