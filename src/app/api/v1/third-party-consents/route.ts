import { adminListSchema, thirdPartyConsentSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createThirdPartyConsent, listThirdPartyConsents } from "@/lib/domain/consent-eway";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listThirdPartyConsents(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createThirdPartyConsent(await parseBody(request, thirdPartyConsentSchema), actor), requestId));
