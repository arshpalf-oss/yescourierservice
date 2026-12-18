import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { closeManifest } from "@/lib/domain/manifests";

export const POST = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, result: await closeManifest(id, actor) }, 200, requestId);
});
