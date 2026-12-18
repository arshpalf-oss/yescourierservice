import { archiveSchema, customerUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archiveCustomer, updateCustomer } from "@/lib/domain/customers";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ customer: await updateCustomer(id, await parseBody(request, customerUpdateSchema), actor) }, 200, requestId);
});
export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, archiveSchema);
  return apiJson({ customer: await archiveCustomer(id, reason, actor) }, 200, requestId);
});
