import { remittanceReconcileSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { reconcileRemittance } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, remittanceReconcileSchema);
  return apiJson({ remittance: await reconcileRemittance(id, reason, actor) }, 200, requestId);
});
