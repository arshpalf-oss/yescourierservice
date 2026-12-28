import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";
import { ForbiddenError } from "@/lib/domain/errors";
import { PERMISSIONS } from "@/lib/permissions";

const mocks = vi.hoisted(() => ({
  sessionFindById: vi.fn(), sessionFindOne: vi.fn(), sessionFind: vi.fn(), sessionCount: vi.fn(), sessionCreate: vi.fn(), sessionUpdate: vi.fn(),
  itemFindOne: vi.fn(), itemFind: vi.fn(), itemCount: vi.fn(), itemCreate: vi.fn(), itemUpdate: vi.fn(), itemUpdateMany: vi.fn(),
  withTransaction: vi.fn(), branchForMutation: vi.fn(), scopeBranchIds: vi.fn(), scanShipment: vi.fn(), receiveManifest: vi.fn(),
  auditLog: vi.fn(), notify: vi.fn(), getSettings: vi.fn(), nextFormattedNumber: vi.fn(), hasPermission: vi.fn(), assertPermission: vi.fn(),
}));

vi.mock("@/models/extensions", () => ({
  ScanSession: { findById: mocks.sessionFindById, findOne: mocks.sessionFindOne, find: mocks.sessionFind, countDocuments: mocks.sessionCount, create: mocks.sessionCreate, findOneAndUpdate: mocks.sessionUpdate },
  ScanItem: { findOne: mocks.itemFindOne, find: mocks.itemFind, countDocuments: mocks.itemCount, create: mocks.itemCreate, findOneAndUpdate: mocks.itemUpdate, updateMany: mocks.itemUpdateMany },
}));
vi.mock("@/models/operations", () => ({ Manifest: { findById: vi.fn() }, Shipment: { findOne: vi.fn() }, ScanRecord: {} }));
vi.mock("@/models/core", () => ({ Branch: { findById: vi.fn() } }));
vi.mock("@/models/delivery", () => ({}));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/lib/domain/masters", () => ({ branchForMutation: mocks.branchForMutation }));
vi.mock("@/lib/domain/queries", () => ({
  scopeBranchIds: mocks.scopeBranchIds,
  anyBranchScope: (ids: string[] | null, fields: string[]) => !ids ? {} : !ids.length ? { _id: null } : { $or: fields.map((field) => ({ [field]: { $in: ids } })) },
}));
vi.mock("@/lib/permissions", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/permissions")>()), hasPermission: mocks.hasPermission, assertPermission: mocks.assertPermission }));
vi.mock("@/lib/security/audit", () => ({ auditLog: mocks.auditLog, notify: mocks.notify }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/domain/numbers", () => ({ nextFormattedNumber: mocks.nextFormattedNumber }));
vi.mock("@/lib/domain/scans", () => ({ scanShipment: mocks.scanShipment }));
vi.mock("@/lib/domain/manifests", () => ({ receiveManifest: mocks.receiveManifest }));
vi.mock("@/lib/domain/scan-codes", () => ({ scanBagCode: vi.fn(), scanManifestCode: vi.fn() }));
vi.mock("@/lib/domain/delivery", () => ({ assignShipmentsToDeliveryRun: vi.fn(), handoverDeliveryRun: vi.fn(), riderDeliver: vi.fn(), riderFail: vi.fn(), riderOutForDelivery: vi.fn(), riderReturn: vi.fn() }));
vi.mock("@/lib/domain/shipment-query", () => ({ getShipmentForActor: vi.fn() }));

import { changeScanSessionStatus, cleanupStaleProcessing, finalizeReceiptSession, listScanSessions, processScanItem, removeScanItem, scanSessionContract } from "@/lib/domain/scan-sessions";

type Loose = Record<string, any>;
type Query<T> = PromiseLike<T> & { session(): Query<T>; lean(): Query<T>; sort(): Query<T>; skip(): Query<T>; limit(): Query<T>; populate(): Query<T> };
function query<T>(value: T | (() => T | Promise<T>)): Query<T> {
  const resolve = () => Promise.resolve(typeof value === "function" ? (value as () => T | Promise<T>)() : value);
  const result: Query<T> = {
    then: (onfulfilled, onrejected) => resolve().then(onfulfilled, onrejected),
    session: () => result, lean: () => result, sort: () => result, skip: () => result, limit: () => result, populate: () => result,
  };
  return result;
}
function doc<T extends Loose>(value: T): T {
  Object.defineProperty(value, "toObject", { enumerable: false, value: () => ({ ...value }) });
  return value;
}
function path(value: Loose, key: string) { return key.split(".").reduce((current, part) => current?.[part], value); }
function setPath(value: Loose, key: string, next: unknown, unset = false) {
  const parts = key.split("."); const last = parts.pop()!;
  let target = value;
  for (const part of parts) target = target[part] ??= {};
  if (unset) delete target[last]; else target[last] = next;
}
function condition(value: unknown, expected: unknown): boolean {
  if (expected && typeof expected === "object" && !(expected instanceof Date) && !Array.isArray(expected)) {
    const record = expected as Loose;
    if ("$in" in record) return record.$in.some((entry: unknown) => String(entry) === String(value));
    if ("$gt" in record) return Number(value) > Number(record.$gt);
    if ("$exists" in record) return record.$exists ? value !== undefined && value !== null : value === undefined || value === null;
  }
  return String(value) === String(expected);
}
function matches(value: Loose, filter: Loose) {
  return Object.entries(filter).every(([key, expected]) => condition(path(value, key), expected));
}
function applyUpdate(value: Loose, update: Loose) {
  for (const [key, next] of Object.entries(update.$set ?? {})) setPath(value, key, next);
  for (const key of Object.keys(update.$unset ?? {})) setPath(value, key, undefined, true);
  for (const [key, next] of Object.entries(update.$inc ?? {})) setPath(value, key, Number(path(value, key) ?? 0) + Number(next));
  for (const [key, next] of Object.entries(update.$addToSet ?? {})) {
    const current = path(value, key) ?? []; if (!current.some((entry: unknown) => String(entry) === String(next))) current.push(next); setPath(value, key, current);
  }
  value.updatedAt = new Date();
}

const ids = {
  session: "64b000000000000000000101", item1: "64b000000000000000000102", item2: "64b000000000000000000103",
  branch: "64b000000000000000000104", user: "64b000000000000000000105", manifest: "64b000000000000000000106", shipment: "64b000000000000000000107",
};
const actor = { userId: ids.user, name: "Scanner", email: "scanner@ycs.test", role: "branch_manager", branchIds: [ids.branch], regionIds: [], permissions: [], requestId: "scan-test" } as ActorContext;
const transactionSession = { id: "caller-transaction" };
const state: { session: Loose; items: Loose[] } = { session: {}, items: [] };

function session(overrides: Loose = {}) {
  return doc({ _id: ids.session, sessionKey: "YCS-SCAN-1", actor: ids.user, branch: ids.branch, mode: "inbound", status: "active", startedAt: new Date(),
    totalItems: 0, acceptedCount: 0, duplicateCount: 0, errorCount: 0, removedCount: 0, version: 0, context: {}, createdAt: new Date(), updatedAt: new Date(), ...overrides });
}
function item(overrides: Loose = {}) {
  return doc({ _id: ids.item1, session: ids.session, sequence: 1, code: "AWB1", normalizedCode: "AWB1", action: "inward", status: "processing",
    message: "Processing scan", requestHash: "hash", idempotencyKey: "scan-key-0001", attemptCount: 1, claimToken: "claim-1", processingStartedAt: new Date(), createdAt: new Date(), updatedAt: new Date(), ...overrides });
}
function domainResult() { return { data: { message: "Recorded", awbNumber: "AWB1", shipmentId: ids.shipment }, duplicate: false }; }

beforeEach(() => {
  vi.resetAllMocks();
  state.session = session(); state.items = [];
  mocks.withTransaction.mockImplementation(async (work) => work(transactionSession));
  mocks.branchForMutation.mockResolvedValue({ _id: ids.branch, region: "region" });
  mocks.scopeBranchIds.mockResolvedValue([ids.branch]);
  mocks.hasPermission.mockImplementation((_actor, permission) => permission !== PERMISSIONS.auditView);
  mocks.assertPermission.mockImplementation(() => undefined);
  mocks.auditLog.mockResolvedValue({}); mocks.notify.mockResolvedValue({});
  mocks.getSettings.mockResolvedValue({ operations: { scanPrefix: "YCS-SCAN" } });
  mocks.nextFormattedNumber.mockResolvedValue("YCS-SCAN-1");
  mocks.scanShipment.mockImplementation(async () => domainResult());
  mocks.receiveManifest.mockResolvedValue({ data: { status: "received", received: 1 }, duplicate: false });

  mocks.sessionFindById.mockImplementation((id) => query(() => String(state.session._id) === String(id) ? state.session : null));
  mocks.sessionFindOne.mockImplementation((filter) => query(() => matches(state.session, filter) ? state.session : null));
  mocks.sessionFind.mockImplementation((filter) => query(() => matches(state.session, filter) ? [state.session] : []));
  mocks.sessionCount.mockImplementation((filter) => query(() => matches(state.session, filter) ? 1 : 0));
  mocks.sessionCreate.mockImplementation(async (rows: Loose[]) => { state.session = session(rows[0]); return [state.session]; });
  mocks.sessionUpdate.mockImplementation((filter, update) => query(() => {
    if (!matches(state.session, filter)) return null; applyUpdate(state.session, update); return state.session;
  }));
  mocks.itemFindOne.mockImplementation((filter) => query(() => state.items.find((entry) => matches(entry, filter)) ?? null));
  mocks.itemFind.mockImplementation((filter) => query(() => state.items.filter((entry) => matches(entry, filter))));
  mocks.itemCount.mockImplementation((filter) => query(() => state.items.filter((entry) => matches(entry, filter)).length));
  mocks.itemCreate.mockImplementation(async (rows: Loose[]) => {
    const created = rows.map((row, index) => item({ ...row, _id: row._id ?? (index ? ids.item2 : ids.item1) })); state.items.push(...created); return created;
  });
  mocks.itemUpdate.mockImplementation((filter, update) => query(() => {
    const found = state.items.find((entry) => matches(entry, filter)); if (!found) return null; applyUpdate(found, update); return found;
  }));
  mocks.itemUpdateMany.mockImplementation((filter, update) => query(() => {
    const found = state.items.filter((entry) => matches(entry, filter)); found.forEach((entry) => applyUpdate(entry, update)); return { modifiedCount: found.length };
  }));
});

const input = { sessionId: ids.session, branchId: ids.branch, code: "awb1", action: "inward", idempotencyKey: "scan-key-0001", payload: {} };

describe("bulk scan retry and resume", () => {
  it("returns the stored result on a canonical retry without executing the domain action twice", async () => {
    const first = await processScanItem(input, actor);
    const replay = await processScanItem({ ...input, code: "AWB1" }, actor);
    expect(first.duplicate).toBe(false);
    expect(replay.duplicate).toBe(true);
    expect(mocks.scanShipment).toHaveBeenCalledTimes(1);
    expect(state.session.totalItems).toBe(1);
    expect(state.session.acceptedCount).toBe(1);
    expect(state.items).toHaveLength(1);
  });

  it("does not steal a fresh processing claim during a concurrent retry", async () => {
    let release!: () => void;
    mocks.scanShipment.mockImplementation(() => new Promise((resolve) => { release = () => resolve(domainResult()); }));
    const first = processScanItem(input, actor);
    await vi.waitFor(() => expect(mocks.scanShipment).toHaveBeenCalledTimes(1));
    await expect(processScanItem(input, actor, {}, { retry: true })).rejects.toThrow(/lease is still active/i);
    expect(mocks.scanShipment).toHaveBeenCalledTimes(1);
    release();
    expect((await first).duplicate).toBe(false);
  });

  it("cleans only stale processing claims once and preserves fresh claims", async () => {
    const now = Date.now();
    state.items = [
      item({ _id: ids.item1, processingStartedAt: new Date(now - scanSessionContract.PROCESSING_LEASE_MS - 1000) }),
      item({ _id: ids.item2, sequence: 2, claimToken: "claim-2", processingStartedAt: new Date(now) }),
    ];
    await expect(cleanupStaleProcessing(ids.session, actor, now)).resolves.toBe(1);
    expect(state.items[0]!.status).toBe("error");
    expect(state.items[0]!.claimToken).toBeUndefined();
    expect(state.items[1]!.status).toBe("processing");
    expect(state.session.errorCount).toBe(1);
    await expect(cleanupStaleProcessing(ids.session, actor, now)).resolves.toBe(0);
    expect(state.session.errorCount).toBe(1);
  });

  it("requires an explicit resume before adding an item to a paused session", async () => {
    state.session.status = "paused";
    await expect(processScanItem(input, actor)).rejects.toThrow(/resume/i);
    await changeScanSessionStatus(ids.session, { status: "active" }, actor);
    expect((await processScanItem(input, actor)).duplicate).toBe(false);
  });
});

describe("bulk scan scope", () => {
  it("denies a forged operational branch before reservation or domain dispatch", async () => {
    mocks.branchForMutation.mockImplementation(() => { throw new ForbiddenError("Outside active scope"); });
    await expect(processScanItem(input, actor)).rejects.toThrow(/outside active scope/i);
    expect(mocks.itemCreate).not.toHaveBeenCalled();
    expect(mocks.scanShipment).not.toHaveBeenCalled();
  });

  it("applies branch narrowing and owner filters to session lists", async () => {
    await listScanSessions(actor, { page: 1, limit: 25 });
    const filter = mocks.sessionFind.mock.calls[0]![0];
    expect(filter.actor).toBe(ids.user);
    expect(filter.$or).toEqual([{ branch: { $in: [ids.branch] } }]);
  });
});

describe("atomic bulk manifest receipt", () => {
  const receiptInput = { manifestId: ids.manifest, damagedAwbs: [], notes: "Destination receipt", idempotencyKey: "receipt-key-0001" };
  function stagedReceipt() {
    state.session = session({ mode: "receipt", totalItems: 2, acceptedCount: 2, version: 4, context: { manifestId: ids.manifest, receivedAwbs: ["AWB1"] } });
    state.items = [
      item({ _id: ids.item1, status: "accepted", claimToken: undefined, processingStartedAt: undefined, result: { pendingReceipt: true, manifestId: ids.manifest, awbNumber: "AWB1" } }),
      item({ _id: ids.item2, sequence: 2, status: "accepted", claimToken: undefined, processingStartedAt: undefined, result: { pendingReceipt: true, manifestId: ids.manifest, awbNumber: "AWB1" } }),
    ];
  }

  it("uses the caller transaction, preserves duplicate AWBs, finalizes items, and replays the same hash", async () => {
    stagedReceipt();
    const first = await finalizeReceiptSession(ids.session, receiptInput, actor);
    expect(first.duplicate).toBe(false);
    expect(mocks.receiveManifest).toHaveBeenCalledTimes(1);
    expect(mocks.receiveManifest.mock.calls[0]![0]).toBe(ids.manifest);
    expect(mocks.receiveManifest.mock.calls[0]![1].receivedAwbs).toEqual(["AWB1", "AWB1"]);
    expect(mocks.receiveManifest.mock.calls[0]![4]).toBe(transactionSession);
    expect(state.session.status).toBe("ended");
    expect(state.items.every((entry) => entry.result.pendingReceipt === false && entry.result.receiptFinalized === true)).toBe(true);

    const replay = await finalizeReceiptSession(ids.session, receiptInput, actor);
    expect(replay.duplicate).toBe(true);
    expect(replay.result).toEqual(first.result);
    expect(mocks.receiveManifest).toHaveBeenCalledTimes(1);
    expect(mocks.itemUpdateMany).toHaveBeenCalledTimes(1);
    await expect(finalizeReceiptSession(ids.session, { ...receiptInput, idempotencyKey: "receipt-key-0002" }, actor)).rejects.toThrow(/different request or payload/i);
    expect(mocks.receiveManifest).toHaveBeenCalledTimes(1);
  });

  it("aborts finalization when the session compare-and-set fails", async () => {
    stagedReceipt();
    mocks.sessionUpdate.mockImplementationOnce(() => query(null));
    await expect(finalizeReceiptSession(ids.session, receiptInput, actor)).rejects.toThrow(/rolled back/i);
    expect(mocks.receiveManifest.mock.calls[0]![4]).toBe(transactionSession);
  });
});

describe("pending receipt item removal", () => {
  it("removes only one pending duplicate and recomputes counters and summary", async () => {
    state.session = session({ mode: "receipt", totalItems: 2, acceptedCount: 2, version: 2, context: { manifestId: ids.manifest, receivedAwbs: ["AWB1"] } });
    state.items = [
      item({ _id: ids.item1, status: "accepted", result: { pendingReceipt: true, manifestId: ids.manifest } }),
      item({ _id: ids.item2, sequence: 2, status: "accepted", result: { pendingReceipt: true, manifestId: ids.manifest } }),
    ];
    const result = await removeScanItem(ids.session, ids.item1, "Duplicate physical scan", actor);
    expect(result.item.status).toBe("removed");
    expect(state.items[1]!.status).toBe("accepted");
    expect(state.session.acceptedCount).toBe(1);
    expect(state.session.removedCount).toBe(1);
    expect(state.session.context.receivedAwbs).toEqual(["AWB1"]);
  });

  it("does not remove finalized staging or change counters when the item CAS loses a race", async () => {
    state.session = session({ mode: "receipt", acceptedCount: 1, version: 2, context: { manifestId: ids.manifest, receivedAwbs: ["AWB1"] } });
    state.items = [item({ status: "accepted", result: { pendingReceipt: false, receiptFinalized: true, manifestId: ids.manifest }, receiptFinalizedAt: new Date() })];
    await expect(removeScanItem(ids.session, ids.item1, "Duplicate physical scan", actor)).rejects.toThrow(/only unfinalized/i);
    expect(state.session.acceptedCount).toBe(1);

    state.items[0]!.result = { pendingReceipt: true, manifestId: ids.manifest }; state.items[0]!.receiptFinalizedAt = undefined;
    mocks.itemUpdate.mockImplementationOnce(() => query(null));
    await expect(removeScanItem(ids.session, ids.item1, "Duplicate physical scan", actor)).rejects.toThrow(/changed concurrently/i);
    expect(state.session.acceptedCount).toBe(1);
    expect(state.session.removedCount).toBe(0);
  });
});
