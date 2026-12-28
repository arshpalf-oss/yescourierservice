import { NextResponse } from "next/server";
import { ewayBillListSchema, ewayBillSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createEWayBill, ewayBillCsv, listEWayBills } from "@/lib/domain/consent-eway";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = ewayBillListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const result = await listEWayBills(actor, input);
  if (input.format === "csv") {
    return new NextResponse(ewayBillCsv(result.records), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ycs-eway-bills-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "private, no-store", "x-request-id": requestId, "x-csv-truncated": String(Boolean(result.truncated)) } });
  }
  return apiJson(result, 200, requestId);
});

export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createEWayBill(await parseBody(request, ewayBillSchema), actor), requestId));
