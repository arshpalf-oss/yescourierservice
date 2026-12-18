import { reportQuerySchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { runReport } from "@/lib/domain/reports";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = reportQuerySchema.parse({ ...Object.fromEntries(request.nextUrl.searchParams), report: "audit", format: "json" });
  return apiJson(await runReport(input, actor), 200, requestId);
});
