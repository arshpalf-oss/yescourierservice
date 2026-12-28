import { scanBulkItemSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { deviceContext } from "@/lib/security/device";
import { processScanItem } from "@/lib/domain/scan-sessions";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const parsed = await parseBody(request, scanBulkItemSchema);
  const input = { ...parsed, sessionId: id };
  const retry = request.nextUrl.searchParams.get("retry") === "true";
  return apiMutation(await processScanItem(input, actor, deviceContext(request), { retry }), 200, requestId);
});
