import { describe, expect, it } from "vitest";
import type { ActorContext } from "@/types/domain";
import { deliveryRunMutationProjection } from "@/lib/domain/delivery-dto";
import { invoiceDocument, shipmentDocument } from "@/lib/pdf/documents";

const actor = (role: ActorContext["role"], permissions: string[]): ActorContext => ({ userId: "64b000000000000000000001", name: "Test", email: "test@ycs.test", role, branchIds: [], regionIds: [], permissions, requestId: "test-request" });

describe("delivery and document finance boundaries", () => {
  it("allow-lists delivery-run creation and replay output", () => {
    const run = { _id: "run-1", runNumber: "DR-1", status: "draft", date: "2026-12-18", branch: "branch-1", rider: "rider-1", idempotencyKey: "private-key", idempotencyRequestHash: "private-hash", createdBy: "user-1" };
    const items = [{ _id: "item-1", shipment: "shipment-1", awbNumber: "AWB-1", status: "assigned", collection: { amount: 900 }, paymentSnapshot: { amountDue: 900 } }];
    const result = deliveryRunMutationProjection(run, items) as any;
    expect(result.run).not.toHaveProperty("idempotencyKey");
    expect(result.run).not.toHaveProperty("idempotencyRequestHash");
    expect(result.run).not.toHaveProperty("createdBy");
    expect(result.items[0]).toEqual({ _id: "item-1", shipment: "shipment-1", awbNumber: "AWB-1", status: "assigned" });
  });

  it("does not use the auditor role name to bypass missing finance permissions", async () => {
    const restricted = actor("auditor", ["shipment.view", "document.view", "audit.view"]);
    await expect(shipmentDocument("64b000000000000000000004", "receipt", restricted)).rejects.toMatchObject({ status: 403 });
    await expect(invoiceDocument("64b000000000000000000005", restricted)).rejects.toMatchObject({ status: 403 });
  });

  it("requires shipment/document permission for labels and finance plus invoice permission for invoices", async () => {
    await expect(shipmentDocument("64b000000000000000000004", "label", actor("booking_staff", ["booking.quote"]))).rejects.toMatchObject({ status: 403 });
    await expect(invoiceDocument("64b000000000000000000005", actor("finance", ["document.view", "invoice.manage"]))).rejects.toMatchObject({ status: 403 });
  });
});
