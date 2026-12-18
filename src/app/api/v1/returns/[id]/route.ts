import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getReturn } from "@/lib/domain/operations-query";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ return: await getReturn(id, actor) }, 200, requestId);
});
