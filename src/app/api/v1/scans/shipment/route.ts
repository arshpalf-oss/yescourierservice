import { scanShipmentSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody } from "@/lib/security/http";
import { scanShipment } from "@/lib/domain/scans";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, scanShipmentSchema);
  const result = await scanShipment(input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown", userAgent: request.headers.get("user-agent") ?? undefined });
  return apiMutation(result, 200, requestId);
});
