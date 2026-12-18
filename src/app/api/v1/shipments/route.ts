import { shipmentListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { listShipments } from "@/lib/domain/shipments";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = shipmentListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listShipments(actor, input), 200, requestId);
});
