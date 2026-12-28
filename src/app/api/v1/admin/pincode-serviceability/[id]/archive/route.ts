import { archiveSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archivePincodeServiceability } from "@/lib/domain/masters";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, archiveSchema);
  return apiJson({ success: true, record: await archivePincodeServiceability(id, input.reason, actor) }, 200, requestId);
});
