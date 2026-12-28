import { adminListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { customerLedgerData } from "@/lib/domain/finance-extended";

export const GET = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await customerLedgerData(actor, id, input), 200, requestId);
});
