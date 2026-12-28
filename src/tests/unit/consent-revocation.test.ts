import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

const mocks = vi.hoisted(() => ({ findById: vi.fn(), idempotentScan: vi.fn(), branchForMutation: vi.fn() }));
vi.mock("@/models/core", () => ({ Branch: {} }));
vi.mock("@/models/operations", () => ({ Shipment: {} }));
vi.mock("@/models/finance", () => ({ Invoice: {} }));
vi.mock("@/models/extensions", () => ({ EWayBillRecord: {}, ThirdPartyConsent: { findById: mocks.findById } }));
vi.mock("@/lib/domain/idempotency", () => ({ idempotentScan: mocks.idempotentScan }));
vi.mock("@/lib/domain/masters", () => ({ branchForMutation: mocks.branchForMutation }));
vi.mock("@/lib/domain/load-household", () => ({ createRegister: vi.fn(), listRegister: vi.fn(), visibleRecord: vi.fn() }));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: vi.fn() }));
vi.mock("@/lib/security/audit", () => ({ auditLog: vi.fn(), notify: vi.fn() }));
vi.mock("@/lib/domain/numbers", () => ({ nextFormattedNumber: vi.fn() }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/domain/queries", () => ({ anyBranchScope: vi.fn(), scopeBranchIds: vi.fn() }));

import { revokeThirdPartyConsent } from "@/lib/domain/consent-eway";

const actor = { userId: "64b000000000000000000001", name: "Consent Tester", email: "consent@ycs.test", role: "branch_manager", branchIds: [], regionIds: [], permissions: ["*"], requestId: "consent-test" } as ActorContext;
const id = "64b000000000000000000010";
const branch = "64b000000000000000000011";
function query(value: unknown) {
  const result = Promise.resolve(value) as Promise<unknown> & { select: () => unknown; lean: () => unknown; session: () => unknown };
  result.select = () => result; result.lean = () => result; result.session = () => result;
  return result;
}

describe("third-party consent revocation replay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findById.mockReturnValue(query({ _id: id, branch }));
    mocks.branchForMutation.mockResolvedValue(undefined);
  });

  it("uses the durable idempotency envelope and returns its replay result", async () => {
    mocks.idempotentScan.mockResolvedValue({ data: { _id: id, status: "revoked" }, duplicate: true });
    const result = await revokeThirdPartyConsent(id, { reason: "Customer withdrew permission", idempotencyKey: "revoke-key-123" }, actor);
    expect(result).toEqual({ data: { _id: id, status: "revoked" }, duplicate: true });
    expect(mocks.idempotentScan).toHaveBeenCalledOnce();
    expect(mocks.idempotentScan.mock.calls[0]?.[0]).toMatchObject({ entityType: "third_party_consent", entityId: id, action: "revoke", branchId: branch, idempotencyKey: "revoke-key-123" });
  });
});
