import { shipmentPatchSchema } from "@/lib/validation/schemas";
import { apiJson, apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { getShipmentDetail, updateShipmentDetails } from "@/lib/domain/shipments";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson(await getShipmentDetail(id, actor), 200, requestId);
});

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, shipmentPatchSchema);
  const result = await updateShipmentDetails(id, input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown" });
  return apiMutation(result, 200, requestId);
});
