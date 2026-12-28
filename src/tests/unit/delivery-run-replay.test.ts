import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

type MockQuery<T> = Promise<T> & { lean(): MockQuery<T>; sort(): MockQuery<T>; session(): MockQuery<T> };
function query<T>(value: T): MockQuery<T> {
  const result = Promise.resolve(value) as MockQuery<T>;
  result.lean = () => result;
  result.sort = () => result;
  result.session = () => result;
  return result;
}

const mocks = vi.hoisted(() => ({
  payloadHash: vi.fn(), runFindOne: vi.fn(), branchFindById: vi.fn(), itemFind: vi.fn(),
  getSettings: vi.fn(), withTransaction: vi.fn(), assertBranchAccess: vi.fn(),
}));

vi.mock("@/lib/permissions", () => ({ assertPermission: vi.fn(), PERMISSIONS: { deliveryManage: "delivery.manage" }, hasPermission: vi.fn() }));
vi.mock("@/lib/auth/scope", () => ({ assertBranchAccess: mocks.assertBranchAccess }));
vi.mock("@/lib/domain/idempotency", () => ({ payloadHash: mocks.payloadHash, idempotentScan: vi.fn() }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/lib/domain/numbers", () => ({ nextFormattedNumber: vi.fn() }));
vi.mock("@/lib/security/audit", () => ({ auditLog: vi.fn() }));
vi.mock("@/lib/domain/transition", () => ({ transitionShipment: vi.fn() }));
vi.mock("@/lib/domain/events", () => ({ appendShipmentEvent: vi.fn() }));
vi.mock("@/lib/domain/exceptions", () => ({ createException: vi.fn() }));
vi.mock("@/lib/domain/scan-presenter", () => ({ scanPresentation: vi.fn() }));
vi.mock("@/lib/domain/shipment-query", () => ({ getShipmentForActor: vi.fn() }));
vi.mock("@/lib/domain/ledger", () => ({ reduceAccountBalance: vi.fn() }));
vi.mock("@/lib/integrations/providers", () => ({ providers: { storage: { enabled: false } } }));
vi.mock("@/models/core", () => ({ Branch: { findById: mocks.branchFindById }, User: {}, Vehicle: {} }));
vi.mock("@/models/operations", () => ({ Shipment: {} }));
vi.mock("@/models/delivery", () => ({
  DeliveryRun: { findOne: mocks.runFindOne }, DeliveryRunItem: { find: mocks.itemFind },
  DeliveryProof: {}, FailedDeliveryAttempt: {},
}));
vi.mock("@/models/finance", () => ({ CashCollection: {} }));

import { createDeliveryRun } from "@/lib/domain/delivery";

const ids = {
  run: "64b000000000000000000011", branch: "64b000000000000000000012",
  rider: "64b000000000000000000013", user: "64b000000000000000000014",
  item: "64b000000000000000000015",
};
const actor = { userId: ids.user, name: "Dispatcher", role: "branch_manager", branchIds: [ids.branch], regionIds: [] } as unknown as ActorContext;
const input = { branchId: ids.branch, riderId: ids.rider, date: "2026-12-18", shipmentIds: [], idempotencyKey: "delivery-replay-0001" };
const existing = { _id: ids.run, runNumber: "YCS-RUN-0001", status: "draft", date: "2026-12-18", createdBy: ids.user, branch: ids.branch, rider: ids.rider, vehicle: null, completionStatus: "pending", version: 1, createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z", idempotencyRequestHash: "matching-hash" };
const items = [{ _id: ids.item, run: ids.run, shipment: "64b000000000000000000016", awbNumber: "YCS-AWB-0001", status: "assigned", collection: { amount: 500 } }];
const projected = { data: { run: { _id: ids.run, runNumber: "YCS-RUN-0001", status: "draft", date: "2026-12-18", branch: ids.branch, rider: ids.rider, completionStatus: "pending", version: 1, createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z" }, items: [{ _id: ids.item, shipment: "64b000000000000000000016", awbNumber: "YCS-AWB-0001", status: "assigned" }] }, duplicate: true };

describe("delivery-run creation replay", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.payloadHash.mockReturnValue("matching-hash");
    mocks.runFindOne.mockReturnValue(query(existing));
    mocks.branchFindById.mockReturnValue(query({ _id: ids.branch, name: "Destination" }));
    mocks.itemFind.mockReturnValue(query(items));
  });

  it("returns the original creation envelope and items without starting another transaction", async () => {
    const result = await createDeliveryRun(input, actor);
    expect(result).toEqual(projected);
    expect(mocks.itemFind).toHaveBeenCalledWith({ run: ids.run });
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("rejects reuse of the key for a different payload", async () => {
    mocks.payloadHash.mockReturnValue("different-hash");
    await expect(createDeliveryRun(input, actor)).rejects.toThrow(/replay does not match/i);
    expect(mocks.branchFindById).not.toHaveBeenCalled();
    expect(mocks.itemFind).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("rereads the winner after a concurrent same-key duplicate-key abort", async () => {
    mocks.runFindOne.mockReset();
    mocks.runFindOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query(existing));
    mocks.getSettings.mockResolvedValue({ operations: { runPrefix: "YCS-RUN" } });
    mocks.withTransaction.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: 11000 }));

    const result = await createDeliveryRun(input, actor);
    expect(result).toEqual(projected);
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.runFindOne).toHaveBeenCalledTimes(2);
    expect(mocks.itemFind).toHaveBeenCalledWith({ run: ids.run });
  });
});
