import { bookingSchema } from "@/lib/validation/schemas";
import { apiCreation, apiRoute, parseBody } from "@/lib/security/http";
import { createBooking } from "@/lib/domain/booking";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, bookingSchema);
  return apiCreation(await createBooking(input, actor), requestId, "shipment");
});
