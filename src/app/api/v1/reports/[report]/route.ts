import { NextResponse } from "next/server";
import { reportQuerySchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { reportToCsv, runReport } from "@/lib/domain/reports";
import { reportToPdf } from "@/lib/pdf/registers";
import { pdfResponse } from "@/lib/pdf/response";

export const GET = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { report } = await routeParams<{ report: string }>(routeContext);
  const input = reportQuerySchema.parse({ ...Object.fromEntries(request.nextUrl.searchParams), report });
  const result = await runReport(input, actor);
  const filename = `ycs-${input.report}-${new Date().toISOString().slice(0, 10)}`;
  if (input.format === "csv") {
    return new NextResponse(reportToCsv(result), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}.csv"`, "x-request-id": requestId, "x-csv-truncated": String(Boolean(result.total !== undefined && result.total > result.rows.length)), "cache-control": "private, no-store" } });
  }
  if (input.format === "pdf") {
    return pdfResponse(await reportToPdf(result), `${filename}.pdf`, requestId);
  }
  return apiJson(result, 200, requestId);
});
