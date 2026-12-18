import { deliveryAssignmentSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { assignShipmentsToDeliveryRun } from "@/lib/domain/delivery";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, deliveryAssignmentSchema);
  const result = await assignShipmentsToDeliveryRun(id, input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown" });
  return apiMutation(result, 200, requestId);
});
