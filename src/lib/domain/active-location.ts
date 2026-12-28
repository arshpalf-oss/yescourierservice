import { Branch } from "@/models/core";
import type { ActorContext } from "@/types/domain";
import { assertAssignedBranchAccess } from "@/lib/auth/scope";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { NotFoundError, ValidationError } from "@/lib/domain/errors";

export async function activeLocationData(actor: ActorContext) {
  const branches = await listAccessibleBranches(actor, undefined, false, true);
  const active = actor.activeBranchId ? branches.find((branch) => String(branch._id) === actor.activeBranchId) : undefined;
  return {
    activeBranch: active ? { _id: String(active._id), name: active.name, code: active.code, city: active.city, locationType: active.locationType } : null,
    branches: branches.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, locationType: branch.locationType })),
    scopeLabel: active ? `${active.name} (${active.code})` : "All authorized locations",
  };
}

export async function validateActiveLocation(actor: ActorContext, branchId: string | null) {
  if (branchId === null) return null;
  if (!/^[a-f\d]{24}$/i.test(branchId)) throw new ValidationError("Invalid location identifier");
  const branch = await Branch.findOne({ _id: branchId, active: true, archivedAt: { $exists: false } }).lean();
  if (!branch) throw new NotFoundError("Active branch or hub");
  assertAssignedBranchAccess(actor, branch);
  return { _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, locationType: branch.locationType };
}
