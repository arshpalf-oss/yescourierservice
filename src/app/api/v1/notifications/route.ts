import { notificationListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { listNotifications, markAllNotificationsRead } from "@/lib/domain/notification-service";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = notificationListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listNotifications(actor, input), 200, requestId);
});

export const POST = apiRoute(async (_request, { actor, requestId }) => apiJson({ success: true, ...(await markAllNotificationsRead(actor)) }, 200, requestId), { personalState: true });
