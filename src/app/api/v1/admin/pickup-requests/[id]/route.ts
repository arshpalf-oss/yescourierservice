import { pickupRequestUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { getPickupRequest } from "@/lib/domain/operations-query";
import { updatePickupRequest } from "@/lib/domain/pickup-requests";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ request: await getPickupRequest(id, actor) }, 200, requestId);
});

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, pickupRequestUpdateSchema);
  return apiMutation(await updatePickupRequest(id, input, actor), 200, requestId);
});
