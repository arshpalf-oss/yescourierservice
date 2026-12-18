import { bagShipmentSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { addShipmentToBag } from "@/lib/domain/bags";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, bagShipmentSchema);
  const result = await addShipmentToBag(id, input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown", userAgent: request.headers.get("user-agent") ?? undefined });
  return apiMutation(result, 200, requestId);
});
