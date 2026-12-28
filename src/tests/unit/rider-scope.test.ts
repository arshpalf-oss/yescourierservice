import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

const mocks = vi.hoisted(() => ({
  shipmentFindOne: vi.fn(), branchFindById: vi.fn(), branchFindOne: vi.fn(), runFindById: vi.fn(), itemFindOne: vi.fn(),
  scanRecordFindOne: vi.fn(), withTransaction: vi.fn(),
}));
vi.mock("@/models/core", () => ({ Branch: { findById: mocks.branchFindById, findOne: mocks.branchFindOne } }));
vi.mock("@/models/operations", () => ({
  Shipment: { findOne: mocks.shipmentFindOne }, ShipmentEvent: { find: vi.fn() }, ScanRecord: { findOne: mocks.scanRecordFindOne },
}));
vi.mock("@/models/delivery", () => ({ DeliveryRun: { findById: mocks.runFindById }, DeliveryRunItem: { findOne: mocks.itemFindOne } }));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));

import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { idempotentScan, payloadHash } from "@/lib/domain/idempotency";

function query<T>(value: T) {
  type Query = Promise<T> & { lean(): Query; sort(): Query; session(): Query };
  const result = Promise.resolve(value) as Query;
  result.lean = () => result;
  result.sort = () => result;
  result.session = () => result;
  return result;
}
const ids = {
  user: "64b000000000000000000001", branchA: "64b000000000000000000002", branchB: "64b000000000000000000003",
  shipment: "64b000000000000000000004", run: "64b000000000000000000005", region: "64b000000000000000000006",
};
const branch = { _id: ids.branchA, region: ids.region, active: true, name: "Assigned", code: "A" };
const shipment = { _id: ids.shipment, awbNumber: "YCS-1", originBranch: ids.branchA, currentBranch: ids.branchA, destinationBranch: ids.branchA, activeDeliveryRun: ids.run };
const run = { _id: ids.run, rider: ids.user, branch: ids.branchA };
const rider = {
  userId: ids.user, name: "Rider", email: "rider@ycs.test", role: "delivery_rider", branchIds: [ids.branchA, ids.branchB],
  regionIds: [], permissions: ["*"], requestId: "rider-scope-test", activeBranchId: ids.branchB,
} as ActorContext;

describe("rider assignment and replay scope", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.shipmentFindOne.mockReturnValue(query(shipment));
    mocks.branchFindById.mockReturnValue(query(branch));
    mocks.branchFindOne.mockReturnValue(query(branch));
    mocks.runFindById.mockReturnValue(query(run));
  });

  it("allows an assigned active branch despite an unrelated admin location preference", async () => {
    await expect(getShipmentForActor(ids.shipment, rider)).resolves.toMatchObject({ shipment });
    expect(mocks.branchFindOne).toHaveBeenCalledWith({ _id: ids.branchA, active: true, archivedAt: { $exists: false } });
  });

  it("rejects a rider whose branch assignment was removed", async () => {
    await expect(getShipmentForActor(ids.shipment, { ...rider, branchIds: [ids.branchB] })).rejects.toThrow(/assigned branch or region/i);
  });

  it("rejects an inactive assigned branch", async () => {
    mocks.branchFindOne.mockReturnValue(query(null));
    await expect(getShipmentForActor(ids.shipment, rider)).rejects.toThrow(/not active/i);
  });

  it("uses active assigned scope rather than admin narrowing at the replay boundary", async () => {
    const payload = { value: 1 };
    mocks.scanRecordFindOne.mockReturnValue(query({
      entityType: "shipment", entityId: ids.shipment, action: "deliver", actor: ids.user, branch: ids.branchA,
      requestHash: payloadHash(payload), response: { status: "delivered" },
    }));
    const result = await idempotentScan({ actor: rider, idempotencyKey: "rider-replay-0001", entityType: "shipment", entityId: ids.shipment, action: "deliver", branchId: ids.branchA, payload }, vi.fn());
    expect(result).toEqual({ data: { status: "delivered" }, duplicate: true });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("keeps admin active-location enforcement unchanged", async () => {
    const admin = { ...rider, role: "branch_manager" } as ActorContext;
    await expect(idempotentScan({ actor: admin, idempotencyKey: "admin-replay-0001", entityType: "shipment", entityId: ids.shipment, action: "deliver", branchId: ids.branchA, payload: {} }, vi.fn())).rejects.toThrow(/active location/i);
    expect(mocks.scanRecordFindOne).not.toHaveBeenCalled();
  });
});
