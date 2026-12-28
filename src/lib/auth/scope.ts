import type { ActorContext } from "@/types/domain";
import { ForbiddenError } from "@/lib/domain/errors";

const GLOBAL_ROLES = new Set(["super_admin", "national_operations"]);
type BranchReference = { _id: unknown; region: unknown; active?: boolean; archivedAt?: unknown };

/** Assigned authorization only. Use this for location switching and user administration. */
export function canAccessAssignedBranch(actor: ActorContext, branch: BranchReference): boolean {
  if (GLOBAL_ROLES.has(actor.role)) return true;
  if (actor.branchIds.includes(String(branch._id))) return true;
  return actor.role === "regional_manager" && actor.regionIds.includes(String(branch.region));
}

/**
 * Operational access is assigned scope narrowed by the optional active location.
 * The active location never adds a branch or region to the actor's assignments.
 */
export function canAccessBranch(actor: ActorContext, branch: BranchReference): boolean {
  if (branch.active === false || Boolean(branch.archivedAt)) return false;
  if (!canAccessAssignedBranch(actor, branch)) return false;
  return !actor.activeBranchId || String(branch._id) === actor.activeBranchId;
}

/** Explicit alias for callers that want to document the operational boundary. */
export const canAccessOperationalBranch = canAccessBranch;

/** Multi-location reads require an authorized location and, when set, the active one. */
export function canAccessAnyOperationalBranch(actor: ActorContext, branches: BranchReference[]): boolean {
  return branches.some((branch) => canAccessBranch(actor, branch));
}

export function assertAssignedBranchAccess(actor: ActorContext, branch: BranchReference): void {
  if (!canAccessAssignedBranch(actor, branch)) throw new ForbiddenError("This location is outside your assigned branch or region");
}

/** Rider work uses current assignment and branch health, not the admin location filter. */
export function assertActiveAssignedBranchAccess(actor: ActorContext, branch: BranchReference): void {
  if (branch.active === false || Boolean(branch.archivedAt)) throw new ForbiddenError("This location is not active");
  assertAssignedBranchAccess(actor, branch);
}

export function assertBranchAccess(actor: ActorContext, branch: BranchReference): void {
  if (branch.active === false || Boolean(branch.archivedAt)) throw new ForbiddenError("This location is not active");
  if (!canAccessAssignedBranch(actor, branch)) throw new ForbiddenError("This location is outside your assigned branch or region");
  if (actor.activeBranchId && String(branch._id) !== actor.activeBranchId) throw new ForbiddenError("Switch the active location before accessing this operational record");
}

/** Explicit alias for callers that want to document the operational boundary. */
export const assertOperationalBranchAccess = assertBranchAccess;

export function assertAnyOperationalBranchAccess(actor: ActorContext, branches: BranchReference[]): void {
  if (!canAccessAnyOperationalBranch(actor, branches)) throw new ForbiddenError("This record is outside your assigned locations or active location filter");
}

export function assertAnyBranchAccess(actor: ActorContext): void {
  if (!GLOBAL_ROLES.has(actor.role) && actor.branchIds.length === 0 && actor.regionIds.length === 0) {
    throw new ForbiddenError("No branch or region has been assigned to this account");
  }
}
