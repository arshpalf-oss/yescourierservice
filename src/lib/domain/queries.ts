import { Branch, User } from "@/models/core";
import type { ActorContext } from "@/types/domain";


export async function scopeBranchIds(actor: ActorContext): Promise<string[] | null> {
  if (["super_admin", "national_operations"].includes(actor.role)) return null;
  const ids = new Set(actor.branchIds);
  if (actor.role === "regional_manager" && actor.regionIds.length) {
    const regional = await Branch.find({ region: { $in: actor.regionIds } }).distinct("_id");
    regional.forEach((id) => ids.add(String(id)));
  }
  return [...ids];
}

export function anyBranchScope(ids: string[] | null, fields: string[]): Record<string, unknown> {
  if (!ids) return {};
  if (!ids.length) return { _id: null };
  return { $or: fields.map((field) => ({ [field]: { $in: ids } })) };
}

export async function listAccessibleBranches(actor: ActorContext, locationType?: "branch" | "hub", includeInactive = false) {
  const filter: Record<string, unknown> = { archivedAt: { $exists: false }, ...(locationType ? { locationType } : {}), ...(includeInactive ? {} : { active: true }) };
  if (!["super_admin", "national_operations"].includes(actor.role)) {
    const ids = new Set(actor.branchIds);
    if (actor.role === "regional_manager" && actor.regionIds.length) {
      const regional = await Branch.find({ region: { $in: actor.regionIds } }).distinct("_id");
      regional.forEach((id) => ids.add(String(id)));
    }
    if (!ids.size) return [];
    filter._id = { $in: [...ids] };
  }
  return Branch.find(filter).populate("region", "name code").sort({ locationType: 1, state: 1, city: 1, name: 1 }).limit(500).lean();
}

export async function listAssignableRiders(actor: ActorContext, branchId?: string) {
  const filter: Record<string, unknown> = { active: true, role: "delivery_rider", archivedAt: { $exists: false } };
  if (branchId) {
    const branch = await Branch.findById(branchId).lean();
    if (!branch) return [];
    try { (await import("@/lib/auth/scope")).assertBranchAccess(actor, branch); } catch { return []; }
    filter.branchIds = branchId;
  } else if (!["super_admin", "national_operations"].includes(actor.role)) {
    const ids = await scopeBranchIds(actor);
    if (!ids?.length) return [];
    filter.branchIds = { $in: ids };
  }
  return User.find(filter).select("name phone branchIds").sort({ name: 1 }).limit(200).lean();
}
