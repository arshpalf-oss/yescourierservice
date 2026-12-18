import { remittanceSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createRemittance } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ remittance: await createRemittance(await parseBody(request, remittanceSchema), actor) }, 201, requestId));
