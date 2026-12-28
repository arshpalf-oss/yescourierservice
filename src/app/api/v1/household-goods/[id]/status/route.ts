import { householdGoodsStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateHouseholdGoodsStatus } from "@/lib/domain/load-household";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const result = await updateHouseholdGoodsStatus(id, await parseBody(request, householdGoodsStatusSchema), actor);
  return apiJson({ success: true, record: result.data, duplicate: result.duplicate }, 200, requestId);
});
