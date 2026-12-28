import { deliveryAreaSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateDeliveryArea } from "@/lib/domain/masters";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await updateDeliveryArea(id, await parseBody(request, deliveryAreaSchema), actor) }, 200, requestId);
});
