import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSession } from "mongoose";
import type { ActorContext } from "@/types/domain";

const mocks = vi.hoisted(() => ({
  find: vi.fn(), findOne: vi.fn(), findById: vi.fn(), findOneAndUpdate: vi.fn(),
  withTransaction: vi.fn(), branchForMutation: vi.fn(), auditLog: vi.fn(), notify: vi.fn(), listRegister: vi.fn(),
  getSettings: vi.fn(), anyBranchScope: vi.fn(), scopeBranchIds: vi.fn(),
}));
vi.mock("@/models/core", () => ({ Branch: {} }));
vi.mock("@/models/operations", () => ({ Shipment: {} }));
vi.mock("@/models/finance", () => ({ Invoice: {} }));
vi.mock("@/models/extensions", () => ({
  EWayBillRecord: { find: mocks.find, findOne: mocks.findOne, findById: mocks.findById, findOneAndUpdate: mocks.findOneAndUpdate },
  ThirdPartyConsent: {},
}));
vi.mock("@/lib/domain/masters", () => ({ branchForMutation: mocks.branchForMutation }));
vi.mock("@/lib/domain/load-household", () => ({ createRegister: vi.fn(), listRegister: mocks.listRegister, visibleRecord: vi.fn() }));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/lib/security/audit", () => ({ auditLog: mocks.auditLog, notify: mocks.notify }));
vi.mock("@/lib/domain/numbers", () => ({ nextFormattedNumber: vi.fn() }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/domain/queries", () => ({ anyBranchScope: mocks.anyBranchScope, scopeBranchIds: mocks.scopeBranchIds }));

import { cancelEWayBill, effectiveConsentStatus, effectiveEWayBillStatus, listEWayBills, runEWayBillExpiryAlerts } from "@/lib/domain/consent-eway";
import { ewayBillListSchema } from "@/lib/validation/schemas";

const actor = { userId: "64b000000000000000000001", name: "E-Way Tester", email: "eway@ycs.test", requestId: "eway-test", role: "branch_manager", branchIds: [], regionIds: [], permissions: ["*"] } as ActorContext;
const session = { inTransaction: () => true } as unknown as ClientSession;
const ids = { record: "64b000000000000000000010", branch: "64b000000000000000000011" };
function query<T>(value: T) {
  type Query = Promise<T> & { session(): Query; limit(): Query; lean(): Query };
  const result = Promise.resolve(value) as Query;
  result.session = () => result;
  result.limit = () => result;
  result.lean = () => result;
  return result;
}

afterEach(() => vi.useRealTimers());

describe("consent and E-Way Bill effective status", () => {
  it("uses the exact elapsed-expiry boundary and preserves terminal states", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    expect(effectiveConsentStatus({ status: "active", expiresAt: new Date(now) }, now)).toBe("expired");
    expect(effectiveConsentStatus({ status: "active", expiresAt: new Date(now + 1) }, now)).toBe("active");
    expect(effectiveConsentStatus({ status: "revoked", expiresAt: new Date(now + 1000) }, now)).toBe("revoked");
    expect(effectiveEWayBillStatus({ status: "active", validUntil: new Date(now) }, now)).toBe("expired");
    expect(effectiveEWayBillStatus({ status: "active", validUntil: new Date(now + 1) }, now)).toBe("active");
    expect(effectiveEWayBillStatus({ status: "cancelled", validUntil: new Date(now + 1000) }, now)).toBe("cancelled");
    expect(effectiveEWayBillStatus({ status: "expired", validUntil: new Date(now + 1000) }, now)).toBe("expired");
  });
});

describe("E-Way Bill mutation and alert transactions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.branchForMutation.mockResolvedValue(undefined);
    mocks.getSettings.mockResolvedValue({ ewayBill: { enabled: true, expiryAlertDays: 7 } });
    mocks.anyBranchScope.mockReturnValue({});
    mocks.scopeBranchIds.mockResolvedValue(null);
    mocks.withTransaction.mockImplementation(async (work) => work(session));
  });

  it("uses the same elapsed boundary in active and expired list filters", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T12:00:00.000Z"));
    mocks.listRegister.mockResolvedValue({ records: [], total: 0, page: 1, pages: 0 });
    await listEWayBills(actor, ewayBillListSchema.parse({ status: "active" }));
    await listEWayBills(actor, ewayBillListSchema.parse({ status: "expired" }));
    const activeFilters = mocks.listRegister.mock.calls[0]?.[6] as Record<string, any>[];
    const expiredFilters = mocks.listRegister.mock.calls[1]?.[6] as Record<string, any>[];
    expect(activeFilters[0]).toMatchObject({ status: { $in: ["active", "generated", "in_transit"] }, validUntil: { $gt: new Date("2026-12-18T12:00:00.000Z") } });
    expect(expiredFilters[0]?.$or?.[1]?.$and?.[1]?.validUntil?.$lte).toEqual(new Date("2026-12-18T12:00:00.000Z"));
    vi.useRealTimers();
  });

  it("does not audit or notify when the cancellation compare-and-set loses", async () => {
    const record = { _id: ids.record, branch: ids.branch, status: "active", version: 2 };
    mocks.findById.mockReturnValue(query(record));
    mocks.findOneAndUpdate.mockResolvedValue(null);
    await expect(cancelEWayBill(ids.record, { status: "cancelled", reason: "Authorized cancellation" }, actor)).rejects.toThrow(/changed concurrently/i);
    expect(mocks.auditLog).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("retries the whole alert transaction after a duplicate-key abort", async () => {
    const candidate = { _id: ids.record, branch: ids.branch, ewayBillNumber: "EWAY-0001", status: "active", version: 1, validUntil: new Date(Date.now() + 3600000) };
    mocks.find.mockReturnValue(query([candidate]));
    mocks.withTransaction.mockReset();
    mocks.withTransaction.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: 11000 }));
    mocks.withTransaction.mockImplementationOnce(async (work) => work(session));
    mocks.findOne.mockReturnValue(query(candidate));
    const result = await runEWayBillExpiryAlerts(actor);
    expect(mocks.withTransaction).toHaveBeenCalledTimes(2);
    expect(mocks.notify).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ alerts: 1, expired: 0 });
  });

  it("does not write audit or notification when expiry CAS loses", async () => {
    const candidate = { _id: ids.record, branch: ids.branch, ewayBillNumber: "EWAY-0001", status: "active", version: 1, validUntil: new Date(Date.now() - 1000) };
    mocks.find.mockReturnValue(query([candidate]));
    mocks.findOne.mockReturnValue(query(candidate));
    mocks.findOneAndUpdate.mockResolvedValue(null);
    const result = await runEWayBillExpiryAlerts(actor);
    expect(result).toMatchObject({ alerts: 0, expired: 0 });
    expect(mocks.auditLog).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
