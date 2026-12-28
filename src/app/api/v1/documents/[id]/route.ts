import { apiJson, apiRoute, routeParams } from "@/lib/security/http";
import { getDocumentAttachment } from "@/lib/domain/documents";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ attachment: await getDocumentAttachment(id, actor) }, 200, requestId);
});
