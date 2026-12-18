import { rateCardSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createRateCard } from "@/lib/domain/rating";
import { RateCard } from "@/models/core";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";

export const GET = apiRoute(async (_request, { actor, requestId }) => {
  assertPermission(actor, PERMISSIONS.networkView);
  return apiJson({ rateCards: await RateCard.find({ archivedAt: { $exists: false } }).sort({ priority: -1, code: 1 }).lean() }, 200, requestId);
});
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ rateCard: await createRateCard(await parseBody(request, rateCardSchema), actor) }, 201, requestId));
