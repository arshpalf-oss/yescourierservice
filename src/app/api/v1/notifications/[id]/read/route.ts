import { notificationReadSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { markNotificationRead } from "@/lib/domain/notification-service";

export const PATCH = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, notificationReadSchema);
  return apiJson({ success: true, ...(await markNotificationRead(id, actor, input.read)) }, 200, requestId);
}, { personalState: true });
