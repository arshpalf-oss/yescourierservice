import { archiveSchema, rateCardSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archiveRateCard, updateRateCard } from "@/lib/domain/rating";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ rateCard: await updateRateCard(id, await parseBody(request, rateCardSchema), actor) }, 200, requestId);
});
export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, archiveSchema);
  return apiJson({ rateCard: await archiveRateCard(id, reason, actor) }, 200, requestId);
});
