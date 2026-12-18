import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getDeliveryRun } from "@/lib/domain/operations-query";
export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson(await getDeliveryRun(id, actor), 200, requestId);
});
