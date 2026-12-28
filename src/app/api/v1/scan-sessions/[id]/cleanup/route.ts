import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { cleanupStaleProcessing } from "@/lib/domain/scan-sessions";

export const POST = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const cleaned = await cleanupStaleProcessing(id, actor);
  return apiJson({ success: true, cleaned }, 200, requestId);
});
