import { NextResponse } from "next/server";
import { ewayBillListSchema, ewayBillSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createEWayBill, ewayBillCsv, listEWayBills } from "@/lib/domain/consent-eway";
import { reportToPdf } from "@/lib/pdf/registers";
import { pdfResponse } from "@/lib/pdf/response";

type Loose = Record<string, any>;
const columns = ["ewayBillNumber", "documentNumber", "documentType", "status", "validFrom", "validUntil", "vehicleNumber", "transportMode", "transporterName", "transporterId", "consignorGstin", "consigneeGstin", "placeOfDispatch", "placeOfDelivery", "distanceKm", "declaredValue", "branch"];
export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = ewayBillListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const result = await listEWayBills(actor, input);
  const filename = `ycs-eway-bills-${new Date().toISOString().slice(0, 10)}`;
  if (input.format === "csv") {
    return new NextResponse(ewayBillCsv(result.records), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}.csv"`, "cache-control": "private, no-store", "x-request-id": requestId, "x-csv-truncated": String(Boolean(result.truncated)) } });
  }
  if (input.format === "pdf") {
    const rows = (result.records as Loose[]).map((record) => Object.fromEntries(columns.map((column) => [column, column === "branch" ? record.branch?.code ?? record.branch : record[column]])));
    return pdfResponse(await reportToPdf({ report: "eway-bill-register", columns, rows, generatedAt: new Date().toISOString(), total: result.total, page: 1, pages: 1 }), `${filename}.pdf`, requestId);
  }
  return apiJson(result, 200, requestId);
});

export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createEWayBill(await parseBody(request, ewayBillSchema), actor), requestId));
