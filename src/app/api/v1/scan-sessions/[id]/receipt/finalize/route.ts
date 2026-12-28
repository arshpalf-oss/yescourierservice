import { scanReceiptFinalizeSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { deviceContext } from "@/lib/security/device";
import { finalizeReceiptSession } from "@/lib/domain/scan-sessions";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, scanReceiptFinalizeSchema);
  return apiMutation(await finalizeReceiptSession(id, input, actor, deviceContext(request)), 200, requestId);
});
