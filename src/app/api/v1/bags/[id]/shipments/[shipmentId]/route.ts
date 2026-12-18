import { z } from "zod";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { removeShipmentFromBag } from "@/lib/domain/bags";
import { idempotencyKey } from "@/lib/validation/schemas";

const bodySchema = z.object({ idempotencyKey, reason: z.string().trim().max(1000).optional() }).strict();
export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id, shipmentId } = await routeParams<{ id: string; shipmentId: string }>(routeContext);
  const input = await parseBody(request, bodySchema);
  const result = await removeShipmentFromBag(id, shipmentId, input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown" });
  return apiMutation(result, 200, requestId);
});
