import { bookingSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createBooking } from "@/lib/domain/booking";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, bookingSchema);
  const shipment = await createBooking(input, actor);
  return apiJson({ shipment }, 201, requestId);
});
