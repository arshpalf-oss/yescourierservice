import { employeeSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updateEmployee } from "@/lib/domain/masters";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await updateEmployee(id, await parseBody(request, employeeSchema), actor) }, 200, requestId);
});
