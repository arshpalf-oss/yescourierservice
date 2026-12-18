import { deliveryRunCreateSchema, operationListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createDeliveryRun } from "@/lib/domain/delivery";
import { listDeliveryRuns } from "@/lib/domain/operations-query";
export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = operationListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listDeliveryRuns(actor, input), 200, requestId);
});
export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, deliveryRunCreateSchema);
  return apiJson({ result: await createDeliveryRun(input, actor) }, 201, requestId);
});
