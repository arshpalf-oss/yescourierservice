import { adminListSchema, appReleaseSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createAppRelease, listAppReleases } from "@/lib/domain/app-releases";
import { PERMISSIONS } from "@/lib/permissions";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson({ success: true, ...(await listAppReleases(actor, input)) }, 200, requestId);
}, { permission: PERMISSIONS.releaseManage });

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const result = await createAppRelease(await parseBody(request, appReleaseSchema), actor);
  return apiCreation(result, requestId);
}, { permission: PERMISSIONS.releaseManage });
