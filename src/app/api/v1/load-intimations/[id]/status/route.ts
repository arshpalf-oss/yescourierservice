import { loadIntimationStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateLoadIntimationStatus } from "@/lib/domain/load-household";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await updateLoadIntimationStatus(id, await parseBody(request, loadIntimationStatusSchema), actor) }, 200, requestId);
});
