import { archiveSchema, customerUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archiveCustomer, updateCustomer } from "@/lib/domain/customers";
import { customerProjection } from "@/lib/domain/customer-projection";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ customer: customerProjection(await updateCustomer(id, await parseBody(request, customerUpdateSchema), actor), actor) }, 200, requestId);
});
export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, archiveSchema);
  return apiJson({ customer: customerProjection(await archiveCustomer(id, reason, actor), actor) }, 200, requestId);
});
