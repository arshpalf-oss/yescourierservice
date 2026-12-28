import { adminListSchema, deliveryAreaSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createDeliveryArea, listDeliveryAreas } from "@/lib/domain/masters";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listDeliveryAreas(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ success: true, record: await createDeliveryArea(await parseBody(request, deliveryAreaSchema), actor) }, 201, requestId));
