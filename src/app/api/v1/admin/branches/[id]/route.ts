import { archiveSchema, branchSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { archiveBranch, updateBranch } from "@/lib/domain/network";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, branchSchema.partial().extend({ reason: archiveSchema.shape.reason }).strict());
  return apiJson({ branch: await updateBranch(id, input, actor) }, 200, requestId);
});
export const DELETE = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, archiveSchema);
  return apiJson({ branch: await archiveBranch(id, reason, actor) }, 200, requestId);
});
