import { NextResponse } from "next/server";
import { reportQuerySchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { reportToCsv, runReport } from "@/lib/domain/reports";

export const GET = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { report } = await routeParams<{ report: string }>(routeContext);
  const input = reportQuerySchema.parse({ ...Object.fromEntries(request.nextUrl.searchParams), report });
  const result = await runReport(input, actor);
  if (input.format === "csv") {
    return new NextResponse(reportToCsv(result), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ycs-${input.report}-${new Date().toISOString().slice(0, 10)}.csv"`, "x-request-id": requestId, "cache-control": "no-store" } });
  }
  return apiJson(result, 200, requestId);
});
