import { describe, expect, it } from "vitest";
import type { ActorContext } from "@/types/domain";
import { canViewCustomerFinance } from "@/lib/permissions";
import { customerProjection } from "@/lib/domain/customer-projection";
import { shipmentDetailProjection } from "@/lib/domain/shipments";

const actor = (permissions: string[]): ActorContext => ({ userId: "64b000000000000000000001", name: "Test", email: "test@ycs.test", role: "booking_staff", branchIds: [], regionIds: [], permissions, requestId: "test-request" });
const customer = { _id: "64b000000000000000000002", customerCode: "C-1", name: "Customer", mobile: "9999999999", creditLimit: 5000, codLimit: 2000, outstandingBalance: 400, codOutstanding: 100, homeBranch: "64b000000000000000000003" };
const shipment = { _id: "64b000000000000000000004", awbNumber: "YCS-1", currentStatus: "booked", serviceType: "standard", parcelDetails: { packages: 1 }, pricingSnapshot: { total: 500 }, paymentSnapshot: { codAmount: 100 }, customerAccountSnapshot: { customerId: customer._id }, bookingIdempotencyKey: "secret-key", bookingRequestHash: "hash" };

describe("explicit customer finance projections", () => {
  it("does not treat booking quote permission as customer finance permission", () => {
    expect(canViewCustomerFinance(actor(["booking.quote"]))).toBe(false);
    expect(canViewCustomerFinance(actor(["finance.view"]))).toBe(true);
    expect(canViewCustomerFinance(actor(["ledger.view"]))).toBe(true);
  });

  it("omits customer balances and limits without the gate", () => {
    const result = customerProjection(customer, actor(["customer.view"])) as Record<string, unknown>;
    expect(result).toMatchObject({ customerCode: "C-1", name: "Customer" });
    expect(result).not.toHaveProperty("creditLimit");
    expect(result).not.toHaveProperty("outstandingBalance");
    expect(customerProjection(customer, actor(["finance.view"]))).toMatchObject({ creditLimit: 5000, outstandingBalance: 400 });
  });

  it("allow-lists shipment details and removes financial and replay internals", () => {
    const restricted = shipmentDetailProjection(shipment, actor(["shipment.view"])) as Record<string, any>;
    expect(restricted).not.toHaveProperty("pricingSnapshot");
    expect(restricted).not.toHaveProperty("paymentSnapshot");
    expect(restricted).not.toHaveProperty("customerAccountSnapshot");
    expect(restricted).not.toHaveProperty("bookingIdempotencyKey");
    expect(restricted).not.toHaveProperty("bookingRequestHash");
    const financial = shipmentDetailProjection(shipment, actor(["finance.view"])) as Record<string, any>;
    expect(financial.pricingSnapshot).toEqual({ total: 500 });
    expect(financial).not.toHaveProperty("bookingIdempotencyKey");
  });
});
