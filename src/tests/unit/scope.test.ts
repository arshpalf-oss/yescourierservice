import { describe, expect, it } from "vitest";
import type { ActorContext } from "@/types/domain";
import {
  assertActiveAssignedBranchAccess,
  assertAssignedBranchAccess,
  assertBranchAccess,
  canAccessAnyOperationalBranch,
  canAccessAssignedBranch,
  canAccessBranch,
} from "@/lib/auth/scope";
import { anyBranchScope, emptyScopeFilter } from "@/lib/domain/queries";

const ids = {
  user: "64b000000000000000000001",
  branchA: "64b000000000000000000002",
  branchB: "64b000000000000000000003",
  branchC: "64b000000000000000000004",
  regionA: "64b000000000000000000005",
  regionB: "64b000000000000000000006",
};

function actor(overrides: Partial<ActorContext> = {}): ActorContext {
  return {
    userId: ids.user,
    name: "Scope Test",
    email: "scope@ycs.test",
    role: "branch_manager",
    branchIds: [ids.branchA, ids.branchB],
    regionIds: [],
    permissions: [],
    requestId: "scope-test",
    ...overrides,
  };
}

const branchA = { _id: ids.branchA, region: ids.regionA };
const branchB = { _id: ids.branchB, region: ids.regionA };
const branchC = { _id: ids.branchC, region: ids.regionB };

describe("assigned and operational branch scope", () => {
  it("keeps assigned administration independent of the active location preference", () => {
    const user = actor({ activeBranchId: ids.branchA });
    expect(canAccessAssignedBranch(user, branchB)).toBe(true);
    expect(() => assertAssignedBranchAccess(user, branchB)).not.toThrow();
    expect(canAccessBranch(user, branchB)).toBe(false);
    expect(() => assertBranchAccess(user, branchB)).toThrow(/active location/i);
  });

  it("never lets an active location expand assigned authorization", () => {
    const user = actor({ activeBranchId: ids.branchC });
    expect(canAccessAssignedBranch(user, branchC)).toBe(false);
    expect(canAccessBranch(user, branchC)).toBe(false);
    expect(() => assertBranchAccess(user, branchC)).toThrow(/assigned branch or region/i);
  });

  it("allows a regional manager only within assigned regions and the active branch", () => {
    const user = actor({ role: "regional_manager", branchIds: [], regionIds: [ids.regionA], activeBranchId: ids.branchA });
    expect(canAccessBranch(user, branchA)).toBe(true);
    expect(canAccessBranch(user, branchB)).toBe(false);
    expect(canAccessBranch(user, branchC)).toBe(false);
    expect(canAccessAssignedBranch(user, branchB)).toBe(true);
  });

  it("requires the active location to be one of a multi-location record's authorized branches", () => {
    const user = actor({ activeBranchId: ids.branchA });
    expect(canAccessAnyOperationalBranch(user, [branchA, branchC])).toBe(true);
    expect(canAccessAnyOperationalBranch(user, [branchB, branchC])).toBe(false);
    expect(canAccessAnyOperationalBranch(actor(), [branchB, branchC])).toBe(true);
    expect(canAccessAnyOperationalBranch(actor(), [branchC])).toBe(false);
  });

  it("applies the active filter to global operators without changing their assigned scope", () => {
    const user = actor({ role: "super_admin", branchIds: [], activeBranchId: ids.branchA });
    expect(canAccessAssignedBranch(user, branchC)).toBe(true);
    expect(canAccessBranch(user, branchA)).toBe(true);
    expect(canAccessBranch(user, branchC)).toBe(false);
  });

  it("checks rider branch health and assignment without applying the admin location filter", () => {
    const rider = actor({ role: "delivery_rider", branchIds: [ids.branchA], activeBranchId: ids.branchB });
    expect(() => assertActiveAssignedBranchAccess(rider, branchA)).not.toThrow();
    expect(() => assertActiveAssignedBranchAccess(rider, { ...branchA, active: false })).toThrow(/not active/i);
    expect(() => assertActiveAssignedBranchAccess(rider, { ...branchA, archivedAt: new Date() })).toThrow(/not active/i);
    expect(() => assertActiveAssignedBranchAccess(rider, branchC)).toThrow(/assigned branch or region/i);
  });

  it("keeps empty scope false when a record ID filter is added later", () => {
    const filter: Record<string, unknown> = { ...anyBranchScope([], ["origin", "destination"]), _id: ids.branchA };
    expect(filter).toEqual({ ...emptyScopeFilter(), _id: ids.branchA });
    expect(filter.$expr).toEqual({ $eq: [1, 0] });
    expect(filter).not.toHaveProperty("$or");
  });
});
