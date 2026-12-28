import { ewayBillStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { cancelEWayBill } from "@/lib/domain/consent-eway";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await cancelEWayBill(id, await parseBody(request, ewayBillStatusSchema), actor) }, 200, requestId);
});
