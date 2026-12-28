import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  scopeBranchIds: vi.fn(), bagFind: vi.fn(), bagCount: vi.fn(), exceptionFind: vi.fn(), exceptionCount: vi.fn(), pickupFind: vi.fn(), pickupCount: vi.fn(),
}));
vi.mock("@/lib/domain/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/domain/queries")>()),
  scopeBranchIds: mocks.scopeBranchIds,
}));
vi.mock("@/models/core", () => ({ Branch: {} }));
vi.mock("@/models/operations", () => ({
  BagOrContainer: { find: mocks.bagFind, countDocuments: mocks.bagCount }, Manifest: {}, ManifestItem: {}, Shipment: {},
}));
vi.mock("@/models/delivery", () => ({ DeliveryRun: {}, DeliveryRunItem: {}, ReturnToOriginRecord: {} }));
vi.mock("@/models/admin", () => ({
  ExceptionCase: { find: mocks.exceptionFind, countDocuments: mocks.exceptionCount },
  PickupRequest: { find: mocks.pickupFind, countDocuments: mocks.pickupCount },
}));

import { listBags, listExceptions, listPickupRequests } from "@/lib/domain/operations-query";
import { operationListSchema } from "@/lib/validation/schemas";
import type { ActorContext } from "@/types/domain";

function query() {
  return {
    populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue([]),
  };
}
const actor: ActorContext = {
  userId: "64b000000000000000000001", name: "No Scope", email: "none@ycs.test", role: "branch_manager",
  branchIds: [], regionIds: [], permissions: ["bag.view", "exception.view", "pickup.manage"], requestId: "empty-scope-test",
};
const input = operationListSchema.parse({ id: "64b000000000000000000099" });

describe("empty operational scope remains authoritative", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.scopeBranchIds.mockResolvedValue([]);
    for (const find of [mocks.bagFind, mocks.exceptionFind, mocks.pickupFind]) find.mockImplementation(() => query());
    for (const count of [mocks.bagCount, mocks.exceptionCount, mocks.pickupCount]) count.mockResolvedValue(0);
  });

  it.each([
    ["bag", listBags, mocks.bagFind],
    ["exception", listExceptions, mocks.exceptionFind],
    ["pickup", listPickupRequests, mocks.pickupFind],
  ])("does not overwrite the false %s scope with an ID filter", async (_name, list, find) => {
    await list(actor, input);
    expect(find).toHaveBeenCalledOnce();
    const filter = find.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(filter).toMatchObject({ _id: input.id, $expr: { $eq: [1, 0] } });
  });
});
