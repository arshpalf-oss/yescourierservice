import { z } from "zod";
import { idempotencyKey } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { removeShipmentFromManifest } from "@/lib/domain/manifests";

export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id, shipmentId } = await routeParams<{ id: string; shipmentId: string }>(routeContext);
  const { idempotencyKey: key } = await parseBody(request, z.object({ idempotencyKey }).strict());
  const result = await removeShipmentFromManifest(id, shipmentId, key, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown" });
  return apiMutation(result, 200, requestId);
});
