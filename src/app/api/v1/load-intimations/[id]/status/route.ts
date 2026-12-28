import { loadIntimationStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateLoadIntimationStatus } from "@/lib/domain/load-household";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const result = await updateLoadIntimationStatus(id, await parseBody(request, loadIntimationStatusSchema), actor);
  return apiJson({ success: true, record: result.data, duplicate: result.duplicate }, 200, requestId);
});
