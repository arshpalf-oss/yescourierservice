import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getLoadIntimation } from "@/lib/domain/load-household";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ record: await getLoadIntimation(id, actor) }, 200, requestId);
});
