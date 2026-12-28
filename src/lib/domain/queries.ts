import { cache } from "react";
import { Branch, User } from "@/models/core";
import type { ActorContext } from "@/types/domain";
import { assertBranchAccess, canAccessAssignedBranch } from "@/lib/auth/scope";

const resolveBranchScope = cache(async (key: string): Promise<string[]> => {
  const [role, branchValue, regionValue] = key.split("|");
  const ids = new Set(branchValue ? branchValue.split(",") : []);
  const regionIds = regionValue ? regionValue.split(",") : [];
  if (role === "regional_manager" && regionIds.length) {
    const regional = await Branch.find({ region: { $in: regionIds } }).distinct("_id");
    regional.forEach((id) => ids.add(String(id)));
  }
  return [...ids];
});

/**
 * Resolve operational list scope. An active location is only a narrowing filter:
 * it must still exist, be active, and belong to the actor's assigned scope.
 */
export async function scopeBranchIds(actor: ActorContext): Promise<string[] | null> {
  if (!actor.activeBranchId) return authorizedScopeBranchIds(actor);
  const branch = await Branch.findOne({ _id: actor.activeBranchId, active: true, archivedAt: { $exists: false } }).select("region").lean();
  if (!branch || !canAccessAssignedBranch(actor, branch)) return [];
  return [String(branch._id)];
}

/** Full assigned scope, used for location pickers, user administration, and notifications. */
export async function authorizedScopeBranchIds(actor: ActorContext): Promise<string[] | null> {
  if (["super_admin", "national_operations"].includes(actor.role)) return null;
  const key = [actor.role, [...actor.branchIds].sort().join(","), [...actor.regionIds].sort().join(",")].join("|");
  return resolveBranchScope(key);
}

/** Region-only records have no branch ID, so their active filter needs the active branch's region. */
export async function canAccessOperationalRegion(actor: ActorContext, regionId: string): Promise<boolean> {
  const global = ["super_admin", "national_operations"].includes(actor.role);
  if (!global && !(actor.role === "regional_manager" && actor.regionIds.includes(regionId))) return false;
  if (!actor.activeBranchId) return true;
  const ids = await scopeBranchIds(actor);
  if (!ids?.length) return false;
  const active = await Branch.findById(ids[0]).select("region").lean();
  return Boolean(active && String(active.region) === regionId);
}

/** A composable false predicate: later `_id` filters cannot erase empty scope. */
export function emptyScopeFilter(): Record<string, unknown> {
  return { $expr: { $eq: [1, 0] } };
}

export function anyBranchScope(ids: string[] | null, fields: string[]): Record<string, unknown> {
  if (!ids) return {};
  if (!ids.length) return emptyScopeFilter();
  return { $or: fields.map((field) => ({ [field]: { $in: ids } })) };
}

export async function listAccessibleBranches(actor: ActorContext, locationType?: "branch" | "hub", includeInactive = false, ignoreActive = false) {
  const filter: Record<string, unknown> = { archivedAt: { $exists: false }, ...(locationType ? { locationType } : {}), ...(includeInactive ? {} : { active: true }) };
  const ids = await (ignoreActive ? authorizedScopeBranchIds(actor) : scopeBranchIds(actor));
  if (ids) {
    if (!ids.length) return [];
    filter._id = { $in: ids };
  }
  return Branch.find(filter).populate("region", "name code").sort({ locationType: 1, state: 1, city: 1, name: 1 }).limit(500).lean();
}

export async function listAssignableRiders(actor: ActorContext, branchId?: string) {
  const filter: Record<string, unknown> = { active: true, role: "delivery_rider", archivedAt: { $exists: false } };
  if (branchId) {
    const branch = await Branch.findById(branchId).lean();
    if (!branch) return [];
    try { assertBranchAccess(actor, branch); } catch { return []; }
    filter.branchIds = branchId;
  } else {
    const ids = await scopeBranchIds(actor);
    if (ids) {
      if (!ids.length) return [];
      filter.branchIds = { $in: ids };
    }
  }
  return User.find(filter).select("name phone branchIds").sort({ name: 1 }).limit(200).lean();
}
