import { bagCreateSchema, operationListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createBag } from "@/lib/domain/bags";
import { listBags } from "@/lib/domain/operations-query";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = operationListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listBags(actor, input), 200, requestId);
});
export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, bagCreateSchema);
  return apiJson({ bag: await createBag(input, actor) }, 201, requestId);
});
