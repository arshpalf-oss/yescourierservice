import { operationListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { listReturns } from "@/lib/domain/operations-query";
export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = operationListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listReturns(actor, input), 200, requestId);
});
