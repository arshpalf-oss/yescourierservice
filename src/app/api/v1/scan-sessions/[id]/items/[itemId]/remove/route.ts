import { scanItemRemoveSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { removeScanItem } from "@/lib/domain/scan-sessions";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id, itemId } = await routeParams<{ id: string; itemId: string }>(routeContext);
  const input = await parseBody(request, scanItemRemoveSchema);
  return apiMutation(await removeScanItem(id, itemId, input.reason, actor), 200, requestId);
});
