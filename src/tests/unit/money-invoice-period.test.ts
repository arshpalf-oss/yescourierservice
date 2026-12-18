import { describe, expect, it } from "vitest";
import { isCentAmount, toCents } from "@/lib/money";
import { invoicePeriod } from "@/lib/domain/invoice-period";
import { collectionSchema, creditAdjustmentSchema, invoicePaymentSchema } from "@/lib/validation/schemas";

const ids = {
  collection: "64b000000000000000000002", shipment: "64b000000000000000000003",
  customer: "64b000000000000000000004", branch: "64b000000000000000000001",
  invoice: "64b000000000000000000006",
};

describe("cent precision", () => {
  it("accepts cent values and binary arithmetic noise but rejects real sub-cent values", () => {
    expect(isCentAmount(0.29)).toBe(true);
    expect(isCentAmount(0.1 + 0.2)).toBe(true);
    expect(isCentAmount(100_000_000)).toBe(true);
    expect(isCentAmount(1.001)).toBe(false);
    expect(isCentAmount(Number.NaN)).toBe(false);
    expect(isCentAmount(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isCentAmount(Number.MAX_VALUE)).toBe(false);
    expect(toCents(0.29)).toBe(29);
  });

  it("enforces cent precision on collection, invoice payment, and signed credit adjustments", () => {
    const collection = { collectionId: ids.collection, shipmentId: ids.shipment, customerId: ids.customer, branchId: ids.branch, amount: 10.25, paymentMode: "cash" };
    expect(collectionSchema.safeParse(collection).success).toBe(true);
    expect(collectionSchema.safeParse({ ...collection, amount: 10.251 }).success).toBe(false);
    expect(collectionSchema.safeParse({ ...collection, amount: 0.1 + 0.2 }).success).toBe(true);

    const payment = { invoiceId: ids.invoice, branchId: ids.branch, amount: 10.25, paymentMode: "bank_manual", reference: "BANK-123", reason: "Invoice settlement" };
    expect(invoicePaymentSchema.safeParse(payment).success).toBe(true);
    expect(invoicePaymentSchema.safeParse({ ...payment, amount: 10.251 }).success).toBe(false);

    const adjustment = { customerId: ids.customer, type: "outstanding", value: -10.25, reason: "Approved correction" };
    expect(creditAdjustmentSchema.safeParse(adjustment).success).toBe(true);
    expect(creditAdjustmentSchema.safeParse({ ...adjustment, value: -10.251 }).success).toBe(false);
  });
});

describe("invoice period", () => {
  it("uses the issued calendar year rather than the UTC year at Indian New Year", () => {
    expect(invoicePeriod("2026-01-01", false)).toEqual({ sequenceKey: "invoice:calendar:2026", financialYearStart: undefined });
    expect(invoicePeriod("2026-12-31", false).sequenceKey).toBe("invoice:calendar:2026");
  });

  it("uses the Indian April-March financial year", () => {
    expect(invoicePeriod("2026-01-01", true)).toEqual({ sequenceKey: "invoice:fy:2025", financialYearStart: 2025 });
    expect(invoicePeriod("2026-04-01", true)).toEqual({ sequenceKey: "invoice:fy:2026", financialYearStart: 2026 });
    expect(invoicePeriod("2027-03-31", true)).toEqual({ sequenceKey: "invoice:fy:2026", financialYearStart: 2026 });
  });
});
