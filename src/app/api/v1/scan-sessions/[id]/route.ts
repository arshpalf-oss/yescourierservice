import { scanSessionStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { changeScanSessionStatus, getScanSession } from "@/lib/domain/scan-sessions";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson(await getScanSession(id, actor), 200, requestId);
});

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, scanSessionStatusSchema);
  return apiMutation(await changeScanSessionStatus(id, input, actor), 200, requestId);
});
