import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  scopeBranchIds: vi.fn(), canAccessOperationalRegion: vi.fn(), shipmentAggregate: vi.fn(), shipmentFind: vi.fn(), shipmentCount: vi.fn(), branchFind: vi.fn(),
  auditFind: vi.fn(), auditCount: vi.fn(),
}));

vi.mock("@/lib/domain/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/domain/queries")>()),
  scopeBranchIds: mocks.scopeBranchIds,
  canAccessOperationalRegion: mocks.canAccessOperationalRegion,
}));
vi.mock("@/models/core", () => ({
  Branch: { find: mocks.branchFind }, CreditAccount: {}, Customer: {}, User: {},
}));
vi.mock("@/models/operations", () => ({
  Manifest: {}, ManifestItem: {}, Shipment: { aggregate: mocks.shipmentAggregate, find: mocks.shipmentFind, countDocuments: mocks.shipmentCount },
}));
vi.mock("@/models/delivery", () => ({ DeliveryRun: {}, DeliveryRunItem: {}, FailedDeliveryAttempt: {}, ReturnToOriginRecord: {} }));
vi.mock("@/models/admin", () => ({ AdminAuditLog: { find: mocks.auditFind, countDocuments: mocks.auditCount }, ExceptionCase: {} }));
vi.mock("@/models/finance", () => ({ CashCollection: {}, Invoice: {} }));

import { runReport } from "@/lib/domain/reports";
import { reportQuerySchema } from "@/lib/validation/schemas";
import type { ActorContext } from "@/types/domain";

function query(value: unknown) {
  const chain = {
    select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
  return chain;
}
const actor = (permissions: string[]): ActorContext => ({
  userId: "64b000000000000000000001", name: "Report Tester", email: "reports@ycs.test", role: "super_admin",
  branchIds: [], regionIds: [], permissions, requestId: "report-test",
});

describe("report query bounds and scope reuse", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.scopeBranchIds.mockResolvedValue(null);
    mocks.branchFind.mockImplementation(() => query([]));
    mocks.shipmentFind.mockImplementation(() => query([]));
    mocks.shipmentCount.mockResolvedValue(0);
    mocks.shipmentAggregate.mockResolvedValue([{ rows: [], total: [{ count: 0 }] }]);
    mocks.auditFind.mockImplementation(() => query([]));
    mocks.auditCount.mockResolvedValue(0);
    mocks.canAccessOperationalRegion.mockResolvedValue(false);
  });

  it("resolves branch scope once and paginates delivery groups inside MongoDB", async () => {
    const input = reportQuerySchema.parse({ report: "delivery-performance", from: "2026-01-01", to: "2026-01-31", page: 2, limit: 25 });
    const result = await runReport(input, actor(["*"]));

    expect(mocks.scopeBranchIds).toHaveBeenCalledOnce();
    expect(mocks.shipmentFind).not.toHaveBeenCalled();
    expect(mocks.shipmentAggregate).toHaveBeenCalledOnce();
    const pipeline = mocks.shipmentAggregate.mock.calls[0]?.[0] as Record<string, any>[];
    const facet = pipeline.find((stage) => stage.$facet)?.$facet;
    expect(facet.rows).toEqual([{ $skip: 25 }, { $limit: 25 }]);
    expect(pipeline.some((stage) => stage.$group)).toBe(true);
    expect(result).toMatchObject({ page: 2, total: 0, rows: [] });
  });

  it("casts branch scope to ObjectIds inside aggregation pipelines", async () => {
    const branchId = "64b000000000000000000002";
    mocks.scopeBranchIds.mockResolvedValue([branchId]);
    const input = reportQuerySchema.parse({ report: "delivery-performance", from: "2026-01-01", to: "2026-01-31" });
    await runReport(input, { ...actor(["reports.view"]), role: "regional_manager", branchIds: [branchId], regionIds: [] });

    const pipeline = mocks.shipmentAggregate.mock.calls[0]?.[0] as Record<string, any>[];
    const match = pipeline[0]?.$match as Record<string, any>;
    const branchCondition = match.$and.find((condition: Record<string, any>) => condition.$or)?.$or;
    expect(branchCondition).toHaveLength(3);
    branchCondition.forEach((condition: Record<string, any>) => {
      const value = Object.values(condition)[0] as Record<string, unknown[]>;
      expect(value.$in?.[0]).toBeInstanceOf(Types.ObjectId);
    });
  });

  it("uses projected, skipped and limited detail queries without financial fields", async () => {
    const input = reportQuerySchema.parse({ report: "shipment-volume", from: "2026-01-01", to: "2026-01-31", page: 3, limit: 10 });
    await runReport(input, actor(["reports.view"]));

    expect(mocks.scopeBranchIds).toHaveBeenCalledOnce();
    const chain = mocks.shipmentFind.mock.results[0]?.value as ReturnType<typeof query>;
    expect(chain.skip).toHaveBeenCalledWith(20);
    expect(chain.limit).toHaveBeenCalledWith(10);
    const projection = chain.select.mock.calls[0]?.[0] as string;
    expect(projection).toContain("awbNumber");
    expect(projection).not.toContain("pricingSnapshot");
    expect(projection).not.toContain("paymentSnapshot");
  });

  it("caps CSV detail exports at 5000 rows regardless of the JSON page", async () => {
    const input = reportQuerySchema.parse({ report: "shipment-volume", from: "2026-01-01", to: "2026-01-31", page: 4, limit: 10, format: "csv" });
    await runReport(input, actor(["*"]));

    const chain = mocks.shipmentFind.mock.results[0]?.value as ReturnType<typeof query>;
    expect(chain.skip).toHaveBeenCalledWith(0);
    expect(chain.limit).toHaveBeenCalledWith(5000);
  });

  it("rejects unbounded or invalid JSON pagination inputs", () => {
    expect(reportQuerySchema.safeParse({ report: "ageing", limit: 501 }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ report: "ageing", page: 0 }).success).toBe(false);
    expect(reportQuerySchema.parse({ report: "ageing" })).toMatchObject({ page: 1, limit: 100, format: "json" });
  });

  it("does not let regional audit clauses bypass active-branch narrowing", async () => {
    const branchId = "64b000000000000000000002";
    const allowedRegion = "64b000000000000000000005";
    const otherRegion = "64b000000000000000000006";
    mocks.scopeBranchIds.mockResolvedValue([branchId]);
    mocks.canAccessOperationalRegion.mockImplementation(async (_actor, regionId) => regionId === allowedRegion);
    const user = { ...actor(["reports.view", "audit.view"]), role: "regional_manager" as const, activeBranchId: branchId, regionIds: [allowedRegion, otherRegion] };
    await runReport(reportQuerySchema.parse({ report: "audit" }), user);

    const filter = mocks.auditFind.mock.calls[0]?.[0] as Record<string, any>;
    expect(filter.$or).toEqual([
      { branch: { $in: [branchId] } },
      { branch: { $in: [null] }, region: allowedRegion },
    ]);
    expect(JSON.stringify(filter)).not.toContain(otherRegion);
  });

  it("keeps an always-false scope when shipment filters are combined", async () => {
    mocks.scopeBranchIds.mockResolvedValue([]);
    await runReport(reportQuerySchema.parse({ report: "shipment-volume", customerId: undefined }), actor(["reports.view"]));
    const filter = mocks.shipmentFind.mock.calls[0]?.[0] as Record<string, any>;
    expect(filter.$and).toContainEqual({ $expr: { $eq: [1, 0] } });
  });
});
