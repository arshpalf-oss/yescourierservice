import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { reconcileDeliveryRun } from "@/lib/domain/delivery";

export const POST = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, result: await reconcileDeliveryRun(id, actor) }, 200, requestId);
});
