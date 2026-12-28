import { ewayBillTransitionSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { transitionEWayBill } from "@/lib/domain/consent-eway";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const result = await transitionEWayBill(id, await parseBody(request, ewayBillTransitionSchema), actor);
  return apiJson({ success: true, record: result.data, duplicate: result.duplicate }, 200, requestId);
});
