import { userUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateUser } from "@/lib/domain/access-admin";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ user: await updateUser(id, await parseBody(request, userUpdateSchema), actor) }, 200, requestId);
});
