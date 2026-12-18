import { manifestCreateSchema, operationListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createManifest } from "@/lib/domain/manifests";
import { listManifests } from "@/lib/domain/operations-query";
export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = operationListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listManifests(actor, input), 200, requestId);
});
export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, manifestCreateSchema);
  return apiJson({ manifest: await createManifest(input, actor) }, 201, requestId);
});
