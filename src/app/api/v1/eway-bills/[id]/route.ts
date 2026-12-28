import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getEWayBill } from "@/lib/domain/consent-eway";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ record: await getEWayBill(id, actor) }, 200, requestId);
});
