import { consentRevokeSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { revokeThirdPartyConsent } from "@/lib/domain/consent-eway";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const result = await revokeThirdPartyConsent(id, await parseBody(request, consentRevokeSchema), actor);
  return apiJson({ success: true, record: result.data, duplicate: result.duplicate }, 200, requestId);
});
