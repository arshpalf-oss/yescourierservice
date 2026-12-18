import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { Shipment } from "@/models/operations";
import { collectionSchema } from "@/lib/validation/schemas";

const ids = {
  collection: "64b000000000000000000002",
  shipment: "64b000000000000000000003",
  customer: "64b000000000000000000004",
  branch: "64b000000000000000000001",
};

describe("operation persistence and input contracts", () => {
  it("casts mutable payment snapshot updates while preserving pricing immutability", () => {
    const update = Shipment.findOneAndUpdate({ _id: new Types.ObjectId() }, {
      $set: {
        "paymentSnapshot.amountDue": 0,
        "paymentSnapshot.amountPaid": 150,
        "paymentSnapshot.collectionStatus": "collected",
        "pricingSnapshot.total": 1,
      },
      $inc: { version: 1 },
    });
    const cast = (update as unknown as { _castUpdate(value: unknown): Record<string, unknown> })._castUpdate(update.getUpdate());

    expect(cast).toEqual({
      $set: {
        "paymentSnapshot.amountDue": 0,
        "paymentSnapshot.amountPaid": 150,
        "paymentSnapshot.collectionStatus": "collected",
      },
      $inc: { version: 1 },
    });
  });

  it("uses a nonunique invoice lookup index so one invoice can cover many shipments", () => {
    const indexes = Shipment.schema.indexes().filter(([fields]) => Object.keys(fields).includes("invoice"));
    expect(indexes).toHaveLength(1);
    expect(indexes[0]?.[0]).toEqual({ invoice: 1 });
    expect(indexes[0]?.[1]?.unique).not.toBe(true);
    expect(indexes[0]?.[1]?.partialFilterExpression).toBeUndefined();
  });

  it("requires an existing collection ID instead of allowing create-then-collect input", () => {
    const value = {
      collectionId: ids.collection,
      shipmentId: ids.shipment,
      customerId: ids.customer,
      branchId: ids.branch,
      amount: 150,
      paymentMode: "cash",
      reason: "Recipient paid at the door",
    };
    expect(collectionSchema.parse(value).collectionId).toBe(ids.collection);
    expect(collectionSchema.safeParse({ ...value, collectionId: undefined }).success).toBe(false);
    expect(collectionSchema.safeParse({ ...value, collectionId: undefined, shipmentId: undefined, customerId: undefined }).success).toBe(false);
  });
});
