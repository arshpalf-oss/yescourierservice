import { Branch, Region, Route, User, Vehicle } from "@/models/core";
import { Manifest, Shipment } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import type { branchSchema, regionSchema, routeSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertAssignedBranchAccess } from "@/lib/auth/scope";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";

async function validateUsers(ids: string[]) {
  if (!ids.length) return;
  const count = await User.countDocuments({ _id: { $in: ids }, active: true });
  if (count !== new Set(ids).size) throw new ValidationError("Every assigned manager/staff user must be active");
}

export async function createRegion(input: z.infer<typeof regionSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    await validateUsers(input.managerIds);
    const [region] = await Region.create([{ ...input, managerIds: input.managerIds }], { session });
    if (!region) throw new ConflictError("Region could not be created");
    if (input.managerIds.length) await User.updateMany({ _id: { $in: input.managerIds } }, { $addToSet: { regionIds: region._id } }, { session });
    await auditLog(actor, { action: "region.created", entityType: "Region", entityId: String(region._id), newValue: { code: region.code, name: region.name } }, session);
    return region;
  });
}

export async function createBranch(input: z.infer<typeof branchSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    const region = await Region.findOne({ _id: input.regionId, active: true }).session(session).lean();
    if (!region) throw new NotFoundError("Active region");
    await validateUsers([...input.managerIds, ...input.staffIds]);
    const { regionId, ...values } = input;
    const [branch] = await Branch.create([{ ...values, region: regionId }], { session });
    if (!branch) throw new ConflictError("Branch could not be created");
    const userIds = [...input.managerIds, ...input.staffIds];
    if (userIds.length) await User.updateMany({ _id: { $in: userIds } }, { $addToSet: { branchIds: branch._id } }, { session });
    await auditLog(actor, { action: "branch.created", entityType: "Branch", entityId: String(branch._id), newValue: { code: branch.code, name: branch.name, capabilities: branch.capabilities }, regionId: String(region._id) }, session);
    return branch;
  });
}

export async function updateBranch(id: string, input: Partial<z.infer<typeof branchSchema>> & { reason: string }, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    const branch = await Branch.findById(id).session(session);
    if (!branch) throw new NotFoundError("Branch");
    const oldValue = { name: branch.name, active: branch.active, capabilities: branch.capabilities, managerIds: branch.managerIds, staffIds: branch.staffIds, region: branch.region };
    const { regionId, managerIds, staffIds, reason, ...values } = input;
    if (regionId) {
      const region = await Region.findOne({ _id: regionId, active: true }).session(session).lean();
      if (!region) throw new NotFoundError("Active region");
      branch.region = regionId as never;
    }
    Object.assign(branch, values);
    if (managerIds || staffIds) {
      const nextManagers = managerIds ?? branch.managerIds.map(String);
      const nextStaff = staffIds ?? branch.staffIds.map(String);
      await validateUsers([...nextManagers, ...nextStaff]);
      const previous = [...branch.managerIds, ...branch.staffIds].map(String);
      const next = [...nextManagers, ...nextStaff];
      branch.managerIds = nextManagers as never; branch.staffIds = nextStaff as never;
      const added = next.filter((userId) => !previous.includes(userId));
      const removed = previous.filter((userId) => !next.includes(userId));
      if (added.length) await User.updateMany({ _id: { $in: added } }, { $addToSet: { branchIds: branch._id } }, { session });
      if (removed.length) await User.updateMany({ _id: { $in: removed } }, { $pull: { branchIds: branch._id } }, { session });
    }
    await branch.save({ session });
    await auditLog(actor, { action: "branch.updated", entityType: "Branch", entityId: id, oldValue, newValue: { name: branch.name, active: branch.active, capabilities: branch.capabilities }, reason, regionId: String(branch.region) }, session);
    return branch;
  });
}

export async function archiveBranch(id: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    const branch = await Branch.findById(id).session(session);
    if (!branch) throw new NotFoundError("Branch");
    const activeShipments = await Shipment.countDocuments({ currentBranch: id, currentStatus: { $nin: ["delivered", "returned_to_sender", "cancelled"] } }).session(session);
    const activeManifests = await Manifest.countDocuments({ $or: [{ origin: id }, { destination: id }], status: { $in: ["draft", "sealed", "dispatched", "received"] } }).session(session);
    if (activeShipments || activeManifests) throw new ConflictError("Location has active custody or manifests; transfer/close them before archiving");
    branch.active = false; branch.archivedAt = new Date(); await branch.save({ session });
    await auditLog(actor, { action: "branch.archived", entityType: "Branch", entityId: id, oldValue: { active: true }, newValue: { active: false, archivedAt: branch.archivedAt }, reason }, session);
    return branch;
  });
}

export async function createRoute(input: z.infer<typeof routeSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    const [origin, destination] = await Promise.all([Branch.findOne({ _id: input.originBranchId, active: true }).session(session).lean(), Branch.findOne({ _id: input.destinationBranchId, active: true }).session(session).lean()]);
    if (!origin || !destination) throw new NotFoundError("Active route location");
    assertAssignedBranchAccess(actor, origin);
    if (input.vehicleId) {
      const vehicle = await Vehicle.findOne({ _id: input.vehicleId, branch: origin._id, active: true, archivedAt: { $exists: false } }).session(session).lean();
      if (!vehicle) throw new ValidationError("Route vehicle must be active and assigned to the origin");
    }
    if (input.reverseRouteId) {
      const reverse = await Route.findById(input.reverseRouteId).session(session).lean();
      if (!reverse || String(reverse.origin) !== input.destinationBranchId || String(reverse.destination) !== input.originBranchId) throw new ValidationError("Reverse route must run from destination back to origin");
    }
    const { originBranchId, destinationBranchId, vehicleId, reverseRouteId, ...values } = input;
    const [route] = await Route.create([{ ...values, origin: originBranchId, destination: destinationBranchId, vehicle: vehicleId, reverseRoute: reverseRouteId }], { session });
    if (!route) throw new ConflictError("Route could not be created");
    await auditLog(actor, { action: "route.created", entityType: "Route", entityId: String(route._id), newValue: { code: route.code, origin: origin.code, destination: destination.code }, branchId: originBranchId }, session);
    return route;
  });
}

export async function archiveRoute(id: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  return withTransaction(async (session) => {
    const route = await Route.findById(id).session(session);
    if (!route) throw new NotFoundError("Route");
    const active = await Manifest.countDocuments({ route: id, status: { $in: ["draft", "sealed", "dispatched", "received"] } }).session(session);
    if (active) throw new ConflictError("Route has active manifests");
    route.active = false; route.archivedAt = new Date(); await route.save({ session });
    await auditLog(actor, { action: "route.archived", entityType: "Route", entityId: id, oldValue: { active: true }, newValue: { active: false }, reason }, session);
    return route;
  });
}

export async function createVehicle(input: { registrationNumber: string; type: string; capacityNote?: string; branchId: string }, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkManage);
  const branch = await Branch.findOne({ _id: input.branchId, active: true }).lean();
  if (!branch) throw new NotFoundError("Active branch");
  assertAssignedBranchAccess(actor, branch);
  const vehicle = await Vehicle.create({ registrationNumber: input.registrationNumber.toUpperCase(), type: input.type, capacityNote: input.capacityNote, branch: branch._id });
  await auditLog(actor, { action: "vehicle.created", entityType: "Vehicle", entityId: String(vehicle._id), newValue: { registrationNumber: vehicle.registrationNumber, type: vehicle.type }, branchId: input.branchId });
  return vehicle;
}
