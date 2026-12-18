import type { ActorContext } from "@/types/domain";
import { ForbiddenError } from "@/lib/domain/errors";

const GLOBAL_ROLES = new Set(["super_admin", "national_operations"]);

export function canAccessBranch(actor: ActorContext, branch: { _id: unknown; region: unknown }): boolean {
  if (GLOBAL_ROLES.has(actor.role)) return true;
  if (actor.branchIds.includes(String(branch._id))) return true;
  return actor.role === "regional_manager" && actor.regionIds.includes(String(branch.region));
}

export function assertBranchAccess(actor: ActorContext, branch: { _id: unknown; region: unknown }): void {
  if (!canAccessBranch(actor, branch)) throw new ForbiddenError("This location is outside your assigned branch or region");
}

export function assertAnyBranchAccess(actor: ActorContext): void {
  if (!GLOBAL_ROLES.has(actor.role) && actor.branchIds.length === 0 && actor.regionIds.length === 0) {
    throw new ForbiddenError("No branch or region has been assigned to this account");
  }
}

export function scopedBranchFilter(actor: ActorContext, field = "branch"): Record<string, unknown> {
  if (GLOBAL_ROLES.has(actor.role)) return {};
  if (actor.role === "regional_manager" && actor.regionIds.length) {
    return { [`${field}RegionIds`]: { $in: actor.regionIds } };
  }
  return { [field]: { $in: actor.branchIds } };
}
