import { exceptionResolveSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { resolveException } from "@/lib/domain/exceptions";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ exception: await resolveException(id, await parseBody(request, exceptionResolveSchema), actor) }, 200, requestId);
});
