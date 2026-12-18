import { archiveSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archiveRoute } from "@/lib/domain/network";

export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, archiveSchema);
  return apiJson({ route: await archiveRoute(id, reason, actor) }, 200, requestId);
});
