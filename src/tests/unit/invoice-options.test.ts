import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({ aggregate: vi.fn(), scopeBranchIds: vi.fn() }));
vi.mock("@/lib/domain/queries", () => ({ scopeBranchIds: mocks.scopeBranchIds, listAccessibleBranches: vi.fn(), anyBranchScope: vi.fn() }));
vi.mock("@/models/core", () => ({
  Branch: {}, CreditAccount: {}, Customer: { aggregate: mocks.aggregate, collection: { name: "customers" } }, CustomerRateCard: {},
  RateCard: {}, Region: {}, Route: {}, User: {}, Vehicle: {},
}));
vi.mock("@/models/operations", () => ({ Shipment: { collection: { name: "shipments" } } }));
vi.mock("@/models/admin", () => ({ AdminAuditLog: {} }));
vi.mock("@/models/finance", () => ({ CashCollection: {}, Invoice: {}, Remittance: {} }));

import { invoiceShipmentOptions } from "@/lib/domain/admin-directory";
import type { ActorContext } from "@/types/domain";

const actor: ActorContext = {
  userId: "64b000000000000000000001", name: "Finance Tester", email: "finance@ycs.test", role: "finance",
  branchIds: ["64b000000000000000000002"], regionIds: [], permissions: ["invoice.manage"], requestId: "invoice-options-test",
};

describe("invoice creation options", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.scopeBranchIds.mockResolvedValue([actor.branchIds[0]]);
    mocks.aggregate.mockResolvedValue([]);
  });

  it("uses home-branch ObjectId scope and bounded indexed customer lookups", async () => {
    await expect(invoiceShipmentOptions(actor)).resolves.toEqual({ shipments: [], customers: [] });
    const pipeline = mocks.aggregate.mock.calls[0]?.[0] as Record<string, any>[];
    expect(pipeline[0]?.$match.homeBranch.$in[0]).toBeInstanceOf(Types.ObjectId);
    const lookup = pipeline.find((stage) => stage.$lookup)?.$lookup;
    expect(lookup.from).toBe("shipments");
    expect(lookup.pipeline).toContainEqual({ $limit: 200 });
    expect(pipeline).toContainEqual({ $limit: 200 });
    expect(mocks.scopeBranchIds).toHaveBeenCalledOnce();
  });
});
