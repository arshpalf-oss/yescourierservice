import { bookingSchema } from "@/lib/validation/schemas";
import { apiCreation, apiRoute, parseBody } from "@/lib/security/http";
import { createBooking } from "@/lib/domain/booking";
import { canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, bookingSchema);
  const result = await createBooking(input, actor);
  const record = result.data as unknown as Record<string, any>;
  // Creation and replay share this projection. Do not return the raw shipment
  // (including payment, customer-account and idempotency internals) to a counter
  // client; bookingQuote permits the total needed by the existing quote UI.
  const shipment = { _id: record._id, awbNumber: record.awbNumber, currentStatus: record.currentStatus, bookingDate: record.bookingDate,
    ...((hasPermission(actor, PERMISSIONS.bookingQuote) || canViewCustomerFinance(actor)) ? { pricingSnapshot: { total: record.pricingSnapshot?.total ?? 0 } } : {}) };
  return apiCreation({ ...result, data: shipment }, requestId, "shipment");
});
