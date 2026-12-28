import { householdGoodsStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateHouseholdGoodsStatus } from "@/lib/domain/load-household";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await updateHouseholdGoodsStatus(id, await parseBody(request, householdGoodsStatusSchema), actor) }, 200, requestId);
});
