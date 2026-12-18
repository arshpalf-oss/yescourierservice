import { z } from "zod";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { cancelDeliveryRun } from "@/lib/domain/delivery";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const { reason } = await parseBody(request, z.object({ reason: z.string().trim().min(5).max(1000) }).strict());
  return apiJson({ success: true, result: await cancelDeliveryRun(id, reason, actor) }, 200, requestId);
});
