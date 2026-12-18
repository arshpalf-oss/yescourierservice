import { customerRateCardSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { assignCustomerRateCard } from "@/lib/domain/rating";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ customerRateCard: await assignCustomerRateCard(await parseBody(request, customerRateCardSchema), actor) }, 200, requestId));
