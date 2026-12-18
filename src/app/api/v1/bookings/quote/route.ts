import { bookingSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { quoteBooking } from "@/lib/domain/booking";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, bookingSchema);
  return apiJson(await quoteBooking(input, actor), 200, requestId);
});
