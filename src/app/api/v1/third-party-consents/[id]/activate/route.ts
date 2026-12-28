import { consentActivationSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { activateThirdPartyConsent } from "@/lib/domain/consent-eway";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const result = await activateThirdPartyConsent(id, await parseBody(request, consentActivationSchema), actor);
  return apiJson({ success: true, record: result.data, duplicate: result.duplicate }, 200, requestId);
});
