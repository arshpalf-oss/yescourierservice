import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getLedgerEntry } from "@/lib/domain/finance-extended";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ record: await getLedgerEntry(id, actor) }, 200, requestId);
});
