import bcrypt from "bcryptjs";
import { Branch, Region, Role, User } from "@/models/core";
import type { ActorContext, Role as RoleType } from "@/types/domain";
import { ROLES } from "@/types/domain";
import type { userCreateSchema, userUpdateSchema, roleUpdateSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from "@/lib/permissions";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";
import { assertAssignedBranchAccess } from "@/lib/auth/scope";
import { authorizedScopeBranchIds } from "@/lib/domain/queries";

const VALID_PERMISSIONS = new Set([...Object.values(PERMISSIONS), "*"]);

async function validateAssignments(input: { role: string; branchIds: string[]; regionIds: string[] }, actor: ActorContext) {
  const [branches, regions] = await Promise.all([
    Branch.find({ _id: { $in: input.branchIds }, active: true }).select("region").lean(),
    Region.find({ _id: { $in: input.regionIds }, active: true }).select("_id").lean(),
  ]);
  if (branches.length !== new Set(input.branchIds).size || regions.length !== new Set(input.regionIds).size) throw new ValidationError("Assigned branches/regions must be active");
  const globalRole = ["super_admin", "national_operations"].includes(input.role);
  if (globalRole && actor.role !== "super_admin") throw new ForbiddenError("Only a Super Admin can assign a global role");
  if (!["super_admin", "national_operations"].includes(actor.role)) {
    branches.forEach((branch) => assertAssignedBranchAccess(actor, branch));
    const allowedRegions = actor.role === "regional_manager" ? actor.regionIds : [];
    if (input.regionIds.some((id) => !allowedRegions.includes(id))) throw new ForbiddenError("A region is outside your assigned scope");
  }
  if (globalRole) return;
  if (input.role === "regional_manager" && !input.regionIds.length) throw new ValidationError("Regional Managers require at least one assigned region");
  if (input.role !== "regional_manager" && !input.branchIds.length) throw new ValidationError("This role requires at least one assigned branch");
  if (input.role === "delivery_rider" && input.regionIds.length) throw new ValidationError("Riders are assigned to branches, not regions");
}

async function assertExistingUserAccess(actor: ActorContext, user: { role: string; branchIds: unknown[]; regionIds: unknown[] }) {
  const globalTarget = ["super_admin", "national_operations"].includes(user.role);
  if (globalTarget && actor.role !== "super_admin") throw new ForbiddenError("Only a Super Admin can manage a global role");
  if (["super_admin", "national_operations"].includes(actor.role)) return;
  const ids = await authorizedScopeBranchIds(actor);
  const branchIds = user.branchIds.map(String); const regionIds = user.regionIds.map(String);
  const allowedRegions = actor.role === "regional_manager" ? actor.regionIds : [];
  if ((!branchIds.length && !regionIds.length) || branchIds.some((id) => !ids?.includes(id)) || regionIds.some((id) => !allowedRegions.includes(id))) {
    throw new ForbiddenError("This user is outside your assigned branch or region");
  }
}

export async function createUser(input: z.infer<typeof userCreateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.userManage);
  await validateAssignments(input, actor);
  const passwordHash = await bcrypt.hash(input.password, 12);
  return withTransaction(async (session) => {
    const [user] = await User.create([{ name: input.name, email: input.email, passwordHash, role: input.role, phone: input.phone,
      branchIds: input.branchIds, regionIds: input.regionIds, active: input.active, tokenVersion: 0 }], { session });
    if (!user) throw new ConflictError("User could not be created");
    await auditLog(actor, { action: "user.created", entityType: "User", entityId: String(user._id), newValue: { name: user.name, email: user.email, role: user.role, branchIds: input.branchIds, regionIds: input.regionIds, active: user.active } }, session);
    const safe = await User.findById(user._id).select("-passwordHash -tokenVersion").session(session).lean();
    return safe;
  });
}

export async function updateUser(id: string, input: z.infer<typeof userUpdateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.userManage);
  await validateAssignments(input, actor);
  return withTransaction(async (session) => {
    const user = await User.findById(id).select("+tokenVersion").session(session);
    if (!user) throw new NotFoundError("User");
    await assertExistingUserAccess(actor, user);
    if (id === actor.userId && (!input.active || input.role !== user.role)) throw new ConflictError("You cannot deactivate yourself or change your own role");
    if (user.role === "super_admin" && (input.role !== "super_admin" || !input.active)) {
      const others = await User.countDocuments({ _id: { $ne: id }, role: "super_admin", active: true }).session(session);
      if (!others) throw new ConflictError("At least one active Super Admin is required");
    }
    const oldValue = { name: user.name, email: user.email, role: user.role, active: user.active, branchIds: user.branchIds, regionIds: user.regionIds };
    const revoke = input.role !== user.role || input.active !== user.active || Boolean(input.password);
    user.name = input.name; user.email = input.email; user.role = input.role; user.phone = input.phone;
    user.branchIds = input.branchIds as never; user.regionIds = input.regionIds as never; user.active = input.active;
    user.archivedAt = input.active ? undefined : new Date();
    if (input.password) user.passwordHash = await bcrypt.hash(input.password, 12);
    if (revoke) user.tokenVersion += 1;
    await user.save({ session });
    await auditLog(actor, { action: "user.updated", entityType: "User", entityId: id, oldValue, newValue: { name: user.name, email: user.email, role: user.role, active: user.active, branchIds: input.branchIds, regionIds: input.regionIds, sessionsRevoked: revoke }, reason: input.reason }, session);
    return await User.findById(id).select("-passwordHash -tokenVersion").session(session).lean();
  });
}

export async function updateRole(input: z.infer<typeof roleUpdateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.roleManage);
  if (input.permissions.some((permission) => !VALID_PERMISSIONS.has(permission))) throw new ValidationError("Unknown permission in role update");
  if (input.role === "super_admin" && (input.permissions.length !== 1 || input.permissions[0] !== "*")) throw new ValidationError("Super Admin must retain full permission");
  if (input.role !== "super_admin" && input.permissions.includes("*")) throw new ForbiddenError("Wildcard permission is restricted to Super Admin");
  if (input.role === "auditor" && input.permissions.some((permission) => !DEFAULT_ROLE_PERMISSIONS.auditor.includes(permission))) throw new ForbiddenError("Auditor role is restricted to read-only permissions");
  const old = await Role.findOne({ key: input.role }).lean();
  const role = await Role.findOneAndUpdate({ key: input.role }, { $set: { name: input.name, description: input.description, permissions: [...new Set(input.permissions)], active: true, system: true } }, { new: true, upsert: true });
  await auditLog(actor, { action: "role.updated", entityType: "Role", entityId: input.role, oldValue: old ? { name: old.name, permissions: old.permissions } : null,
    newValue: { name: role.name, permissions: role.permissions }, reason: input.reason });
  return role;
}

export async function listRoleDefinitions() {
  const records = await Role.find({ active: true }).lean();
  return ROLES.map((key) => records.find((role) => role.key === key) ?? { key: key as RoleType, name: key, description: "", permissions: DEFAULT_ROLE_PERMISSIONS[key as RoleType], active: true, system: true });
}
