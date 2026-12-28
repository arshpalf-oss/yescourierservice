import { appReleaseStatusSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { setAppReleaseStatus } from "@/lib/domain/app-releases";
import { PERMISSIONS } from "@/lib/permissions";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const record = await setAppReleaseStatus(id, await parseBody(request, appReleaseStatusSchema), actor);
  return apiJson({ success: true, release: record }, 200, requestId);
}, { permission: PERMISSIONS.releaseManage });
