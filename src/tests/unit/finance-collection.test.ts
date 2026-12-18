import type { ClientSession } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

type MockQuery<T> = Promise<T> & {
  session(): MockQuery<T>;
  select(): MockQuery<T>;
  lean(): MockQuery<T>;
};

function query<T>(value: T): MockQuery<T> {
  const result = Promise.resolve(value) as MockQuery<T>;
  result.session = () => result;
  result.select = () => result;
  result.lean = () => result;
  return result;
}

const mocks = vi.hoisted(() => ({
  session: { id: "transaction" },
  withTransaction: vi.fn(),
  branchFindOne: vi.fn(),
  customerExists: vi.fn(),
  collectionFindOne: vi.fn(),
  collectionUpdate: vi.fn(),
  collectionCreate: vi.fn(),
  shipmentFindById: vi.fn(),
  shipmentUpdate: vi.fn(),
  reduceBalance: vi.fn(),
  changeBalance: vi.fn(),
  auditLog: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/lib/permissions", () => ({ assertPermission: vi.fn(), PERMISSIONS: { financeManage: "finance.manage", invoiceManage: "invoice.manage" } }));
vi.mock("@/lib/auth/scope", () => ({ assertBranchAccess: vi.fn() }));
vi.mock("@/lib/security/audit", () => ({ auditLog: mocks.auditLog, notify: mocks.notify }));
vi.mock("@/lib/domain/ledger", () => ({ reduceAccountBalance: mocks.reduceBalance, changeAccountBalance: mocks.changeBalance }));
vi.mock("@/lib/domain/numbers", () => ({ formatSequentialNumber: vi.fn(), nextFormattedNumber: vi.fn(), nextSequence: vi.fn() }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/models/core", () => ({
  Branch: { findOne: mocks.branchFindOne },
  Customer: { exists: mocks.customerExists, findById: vi.fn() },
}));
vi.mock("@/models/operations", () => ({
  Shipment: { findById: mocks.shipmentFindById, findOneAndUpdate: mocks.shipmentUpdate },
}));
vi.mock("@/models/finance", () => ({
  CashCollection: { findOne: mocks.collectionFindOne, findOneAndUpdate: mocks.collectionUpdate, create: mocks.collectionCreate },
  Invoice: {}, InvoiceItem: {}, Remittance: {},
}));

import { recordCollection } from "@/lib/domain/finance";

const ids = {
  branch: "64b000000000000000000001",
  collection: "64b000000000000000000002",
  shipment: "64b000000000000000000003",
  customer: "64b000000000000000000004",
  user: "64b000000000000000000005",
};
const actor = { userId: ids.user, name: "Finance User", role: "super_admin", branchIds: [], regionIds: [] } as unknown as ActorContext;
const session = mocks.session as unknown as ClientSession;

const branch = { _id: ids.branch, active: true, name: "Origin" };
const collection = {
  _id: ids.collection, collectionNumber: "YCS-COL-1", branch: ids.branch, shipment: ids.shipment,
  customer: ids.customer, amount: 150, status: "expected", paymentMode: "cash",
};
const shipment = {
  _id: ids.shipment, version: 4, currentBranch: ids.branch, currentStatus: "out_for_delivery", invoice: null,
  pricingSnapshot: { total: 100 },
  paymentSnapshot: { paymentType: "cod", bookingAmount: 100, codAmount: 50, amountDue: 150, amountPaid: 0, collectionStatus: "expected" },
  customerAccountSnapshot: { customerId: ids.customer },
};
const input = {
  collectionId: ids.collection, shipmentId: ids.shipment, customerId: ids.customer, branchId: ids.branch,
  amount: 150, paymentMode: "cash" as const, reason: "Recipient paid at the door",
};

function useExpectedCollection() {
  mocks.collectionFindOne.mockImplementation((filter: Record<string, unknown>) => {
    if (filter._id === ids.collection) return query(collection);
    return query(null);
  });
  mocks.shipmentFindById.mockReturnValue(query(shipment));
  mocks.customerExists.mockReturnValue(query({ _id: ids.customer }));
}

describe("recordCollection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.withTransaction.mockImplementation(async (work: (value: ClientSession) => Promise<unknown>) => work(session));
    mocks.branchFindOne.mockReturnValue(query(branch));
    mocks.collectionFindOne.mockReturnValue(query(null));
    mocks.reduceBalance.mockResolvedValue(undefined);
    mocks.auditLog.mockResolvedValue(undefined);
    mocks.notify.mockResolvedValue(undefined);
  });

  it("requires a non-cash reference before opening a transaction", async () => {
    await expect(recordCollection({ ...input, paymentMode: "upi_manual", reference: " " }, actor)).rejects.toThrow(/reference is required/i);
    expect(mocks.withTransaction).not.toHaveBeenCalled();
    expect(mocks.collectionCreate).not.toHaveBeenCalled();
  });

  it("scopes the expected-row lookup to the requested branch and never creates a replacement", async () => {
    await expect(recordCollection(input, actor)).rejects.toThrow(/Cash collection at this branch/i);
    expect(mocks.collectionFindOne).toHaveBeenCalledWith({ _id: ids.collection, branch: ids.branch });
    expect(mocks.collectionCreate).not.toHaveBeenCalled();
    expect(mocks.collectionUpdate).not.toHaveBeenCalled();
    expect(mocks.reduceBalance).not.toHaveBeenCalled();
  });

  it("rejects an amount that differs from the expected row before reading or writing the shipment", async () => {
    mocks.collectionFindOne.mockReturnValue(query(collection));
    await expect(recordCollection({ ...input, amount: 151 }, actor)).rejects.toThrow(/exact recorded amount 150/i);
    expect(mocks.shipmentFindById).not.toHaveBeenCalled();
    expect(mocks.collectionUpdate).not.toHaveBeenCalled();
  });

  it("rejects duplicate active shipment collections before settlement", async () => {
    useExpectedCollection();
    mocks.collectionFindOne.mockImplementation((filter: Record<string, unknown>) => {
      if (filter._id === ids.collection) return query(collection);
      return query({ _id: "64b000000000000000000099" });
    });

    await expect(recordCollection(input, actor)).rejects.toThrow(/Another active collection/i);
    expect(mocks.collectionUpdate).not.toHaveBeenCalled();
    expect(mocks.shipmentUpdate).not.toHaveBeenCalled();
    expect(mocks.reduceBalance).not.toHaveBeenCalled();
  });

  it("settles the expected row, COD ledger, and shipment snapshot with matching predicates", async () => {
    useExpectedCollection();
    mocks.collectionUpdate.mockImplementation((_filter: unknown, update: { $set: Record<string, unknown> }) => Promise.resolve({ ...collection, ...update.$set }));
    mocks.shipmentUpdate.mockResolvedValue({ ...shipment, paymentSnapshot: { ...shipment.paymentSnapshot, amountDue: 0, amountPaid: 150, collectionStatus: "collected" } });

    const result = await recordCollection(input, actor);

    expect(result.status).toBe("collected");
    expect(mocks.collectionCreate).not.toHaveBeenCalled();
    expect(mocks.collectionUpdate).toHaveBeenCalledWith(
      { _id: ids.collection, branch: ids.branch, status: "expected", amount: 150 },
      expect.objectContaining({ $set: expect.objectContaining({ status: "collected", collectedBy: ids.user }) }),
      { new: true, session },
    );
    expect(mocks.reduceBalance).toHaveBeenCalledWith(ids.customer, "codOutstanding", 50, session);
    expect(mocks.shipmentUpdate).toHaveBeenCalledWith(
      { _id: ids.shipment, version: 4, "paymentSnapshot.amountDue": 150, "paymentSnapshot.amountPaid": 0 },
      { $set: { "paymentSnapshot.amountDue": 0, "paymentSnapshot.amountPaid": 150, "paymentSnapshot.collectionStatus": "collected" }, $inc: { version: 1 } },
      { new: true, session },
    );
  });

  it("does not settle when the shipment and expected-row customers disagree", async () => {
    useExpectedCollection();
    mocks.shipmentFindById.mockReturnValue(query({ ...shipment, customerAccountSnapshot: { customerId: "64b000000000000000000099" } }));

    await expect(recordCollection(input, actor)).rejects.toThrow(/does not match the shipment customer/i);
    expect(mocks.collectionUpdate).not.toHaveBeenCalled();
    expect(mocks.reduceBalance).not.toHaveBeenCalled();
  });
});
