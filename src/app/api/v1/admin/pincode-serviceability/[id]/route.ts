import { pincodeServiceabilitySchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { updatePincodeServiceability } from "@/lib/domain/masters";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return apiJson({ success: true, record: await updatePincodeServiceability(id, await parseBody(request, pincodeServiceabilitySchema), actor) }, 200, requestId);
});
