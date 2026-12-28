import { type ClientSession, type Model } from "mongoose";
import { Branch } from "@/models/core";
import { DeliveryArea, Employee, PincodeServiceability } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema, deliveryAreaSchema, employeeSchema, pincodeServiceabilitySchema } from "@/lib/validation/schemas";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";

type Loose = Record<string, any>;
type ListInput = z.infer<typeof adminListSchema>;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function branchForMutation(actor: ActorContext, id: string, session?: ClientSession) {
  const query = Branch.findOne({ _id: id, active: true, archivedAt: { $exists: false } });
  if (session) query.session(session);
  const branch = await query.lean();
  if (!branch) throw new NotFoundError("Active branch or hub");
  assertBranchAccess(actor, branch);
  if (actor.activeBranchId && actor.activeBranchId !== String(branch._id)) throw new ForbiddenError("Switch the active location before changing this record");
  return branch;
}

export async function listFilter(actor: ActorContext, input: ListInput, fields: string[], searchFields: string[]) {
  const ids = await scopeBranchIds(actor);
  const filter: Loose = anyBranchScope(ids, fields);
  const and: Loose[] = [];
  if (input.branchId) {
    await branchForMutation(actor, input.branchId);
    and.push({ $or: fields.map((field) => ({ [field]: input.branchId })) });
  }
  if (input.status) and.push({ active: input.status === "active" ? true : input.status === "archived" ? false : undefined });
  if (input.status === "archived") and.push({ archivedAt: { $exists: true } });
  else if (input.status === "active" || !input.status) and.push({ archivedAt: { $exists: false } });
  if (input.q) and.push({ $or: searchFields.map((field) => ({ [field]: new RegExp(escape(input.q ?? ""), "i") })) });
  if (and.length) filter.$and = and;
  return filter;
}

async function listRecords(model: Model<any>, actor: ActorContext, input: ListInput, fields: string[], searchFields: string[]) {
  const filter = await listFilter(actor, input, fields, searchFields);
  const [records, total] = await Promise.all([
    model.find(filter).populate("branch", "name code city region").sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    model.countDocuments(filter),
  ]);
  return { records: records as Loose[], total, page: input.page, pages: Math.ceil(total / input.limit) };
}

async function createRecord(model: Model<any>, actor: ActorContext, data: Loose, branchId: string, entityType: string, action: string, reason: string, session?: ClientSession) {
  const branch = await branchForMutation(actor, branchId, session);
  const [record] = await model.create([{ ...data, branch: branch._id, createdBy: actor.userId, updatedBy: actor.userId, active: true }], session ? { session } : undefined);
  if (!record) throw new ConflictError(`${entityType} could not be created`);
  await auditLog(actor, { action, entityType, entityId: String(record._id), newValue: data, reason, branchId }, session);
  return record;
}

async function updateRecord(model: Model<any>, id: string, actor: ActorContext, data: Loose, branchId: string, entityType: string, action: string, reason: string) {
  return withTransaction(async (session) => {
    const existing = await model.findOne({ _id: id, archivedAt: { $exists: false } }).session(session);
    if (!existing) throw new NotFoundError(entityType);
    await branchForMutation(actor, String(existing.branch), session);
    if (String(existing.branch) !== branchId) await branchForMutation(actor, branchId, session);
    const oldValue = existing.toObject() as Loose;
    const record = await model.findOneAndUpdate({ _id: id, archivedAt: { $exists: false } }, { $set: { ...data, branch: branchId, updatedBy: actor.userId } }, { new: true, session });
    if (!record) throw new ConflictError(`${entityType} changed concurrently`);
    await auditLog(actor, { action, entityType, entityId: id, oldValue: { ...oldValue, passwordHash: undefined }, newValue: data, reason, branchId }, session);
    return record;
  });
}

async function archiveRecord(model: Model<any>, id: string, actor: ActorContext, reason: string, entityType: string) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return withTransaction(async (session) => {
    const existing = await model.findById(id).session(session);
    if (!existing) throw new NotFoundError(entityType);
    const branchId = String(existing.branch);
    await branchForMutation(actor, branchId, session);
    if (existing.archivedAt) throw new ConflictError(`${entityType} is already archived`);
    const record = await model.findOneAndUpdate({ _id: id, archivedAt: { $exists: false } }, { $set: { active: false, archivedAt: new Date(), updatedBy: actor.userId } }, { new: true, session });
    if (!record) throw new ConflictError(`${entityType} changed concurrently`);
    await auditLog(actor, { action: `${entityType.toLowerCase()}.archived`, entityType, entityId: id, oldValue: { active: true }, newValue: { active: false, archivedAt: record.archivedAt }, reason, branchId }, session);
    return record;
  });
}

const pincodeData = (input: z.infer<typeof pincodeServiceabilitySchema>) => ({ pinCode: input.pinCode, areaCode: input.areaCode, areaName: input.areaName, serviceTypes: input.serviceTypes, codAvailable: input.codAvailable, pickupAvailable: input.pickupAvailable, deliveryDays: input.deliveryDays, remarks: input.remarks });
export async function createPincodeServiceability(input: z.infer<typeof pincodeServiceabilitySchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return withTransaction((session) => createRecord(PincodeServiceability, actor, pincodeData(input), input.branchId, "PincodeServiceability", "pincode_serviceability.created", input.reason, session));
}
export async function updatePincodeServiceability(id: string, input: z.infer<typeof pincodeServiceabilitySchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return updateRecord(PincodeServiceability, id, actor, pincodeData(input), input.branchId, "PincodeServiceability", "pincode_serviceability.updated", input.reason);
}
export async function listPincodeServiceability(actor: ActorContext, input: ListInput) {
  assertPermission(actor, PERMISSIONS.masterView);
  const result = await listRecords(PincodeServiceability, actor, input, ["branch"], ["pinCode", "areaCode", "areaName"]);
  return { ...result, records: result.records.map((record) => ({ ...record, _id: String(record._id), branch: record.branch ? { _id: String(record.branch._id), name: record.branch.name, code: record.branch.code, city: record.branch.city } : null })) };
}
export async function archivePincodeServiceability(id: string, reason: string, actor: ActorContext) { return archiveRecord(PincodeServiceability, id, actor, reason, "PincodeServiceability"); }

const areaData = (input: z.infer<typeof deliveryAreaSchema>) => ({ areaCode: input.areaCode, name: input.name, pinCode: input.pinCode, city: input.city, state: input.state, zone: input.zone, serviceTypes: input.serviceTypes, deliveryDays: input.deliveryDays, codAvailable: input.codAvailable, pickupAvailable: input.pickupAvailable, remarks: input.remarks });
export async function createDeliveryArea(input: z.infer<typeof deliveryAreaSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return withTransaction((session) => createRecord(DeliveryArea, actor, areaData(input), input.branchId, "DeliveryArea", "delivery_area.created", input.reason, session));
}
export async function updateDeliveryArea(id: string, input: z.infer<typeof deliveryAreaSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return updateRecord(DeliveryArea, id, actor, areaData(input), input.branchId, "DeliveryArea", "delivery_area.updated", input.reason);
}
export async function listDeliveryAreas(actor: ActorContext, input: ListInput) {
  assertPermission(actor, PERMISSIONS.masterView);
  const result = await listRecords(DeliveryArea, actor, input, ["branch"], ["areaCode", "name", "pinCode", "city", "state"]);
  return { ...result, records: result.records.map((record) => ({ _id: String(record._id), areaCode: record.areaCode, name: record.name, pinCode: record.pinCode, city: record.city, state: record.state, zone: record.zone, serviceTypes: record.serviceTypes ?? ["standard"],
    deliveryDays: record.deliveryDays, codAvailable: record.codAvailable, pickupAvailable: record.pickupAvailable, remarks: record.remarks, active: record.active, archivedAt: record.archivedAt, createdAt: record.createdAt, updatedAt: record.updatedAt,
    branch: record.branch ? { _id: String(record.branch._id), name: record.branch.name, code: record.branch.code, city: record.branch.city } : null })) };
}
export async function archiveDeliveryArea(id: string, reason: string, actor: ActorContext) { return archiveRecord(DeliveryArea, id, actor, reason, "DeliveryArea"); }

const employeeData = (input: z.infer<typeof employeeSchema>) => ({ employeeCode: input.employeeCode, user: input.userId, name: input.name, mobile: input.mobile, email: input.email || undefined, designation: input.designation, department: input.department, employmentType: input.employmentType,
  address: input.address, emergencyContactName: input.emergencyContactName, emergencyContactMobile: input.emergencyContactMobile, region: input.regionId, joiningDate: input.joiningDate ? new Date(`${input.joiningDate}T00:00:00+05:30`) : undefined, exitDate: input.exitDate ? new Date(`${input.exitDate}T00:00:00+05:30`) : undefined, notes: input.notes });
export async function createEmployee(input: z.infer<typeof employeeSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  if (input.userId) {
    const { User } = await import("@/models/core");
    const user = await User.findOne({ _id: input.userId, active: true, archivedAt: { $exists: false } }).lean();
    if (!user) throw new ValidationError("Select an active user account or leave the link empty");
  }
  return withTransaction((session) => createRecord(Employee, actor, employeeData(input), input.branchId, "Employee", "employee.created", input.reason, session));
}
export async function updateEmployee(id: string, input: z.infer<typeof employeeSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.masterManage);
  return updateRecord(Employee, id, actor, employeeData(input), input.branchId, "Employee", "employee.updated", input.reason);
}
export async function listEmployees(actor: ActorContext, input: ListInput) {
  assertPermission(actor, PERMISSIONS.masterView);
  const result = await listRecords(Employee, actor, input, ["branch"], ["employeeCode", "name", "designation", "mobile"]);
  const canViewContact = hasPermission(actor, PERMISSIONS.masterManage) || hasPermission(actor, PERMISSIONS.userManage);
  return { ...result, records: result.records.map((record) => ({ _id: String(record._id), employeeCode: record.employeeCode, name: record.name, designation: record.designation, department: record.department, employmentType: record.employmentType, active: record.active, archivedAt: record.archivedAt, joiningDate: record.joiningDate, exitDate: record.exitDate, branch: record.branch ? { _id: String(record.branch._id), name: record.branch.name, code: record.branch.code, city: record.branch.city } : null, ...(canViewContact ? { mobile: record.mobile, email: record.email, address: record.address, emergencyContactName: record.emergencyContactName, emergencyContactMobile: record.emergencyContactMobile, notes: record.notes, userId: record.user ? String(record.user) : null } : {}) })) };
}
export async function archiveEmployee(id: string, reason: string, actor: ActorContext) { return archiveRecord(Employee, id, actor, reason, "Employee"); }

/** Authenticated serviceability with operational branch labels, still no staff/customer data. */
export async function searchServiceabilityForActor(pinCode: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.dashboard);
  if (!/^\d{6}$/.test(pinCode)) throw new ValidationError("Enter a 6-digit PIN code");
  const ids = await scopeBranchIds(actor);
  const scope = anyBranchScope(ids, ["branch"]);
  const [pincodeRecords, deliveryRecords] = await Promise.all([
    PincodeServiceability.find({ ...scope, pinCode, active: true, archivedAt: { $exists: false } }).populate("branch", "name code city state active archivedAt").sort({ areaCode: 1 }).limit(50).lean(),
    DeliveryArea.find({ ...scope, pinCode, active: true, archivedAt: { $exists: false } }).populate("branch", "name code city state active archivedAt").sort({ areaCode: 1 }).limit(50).lean(),
  ]);
  const records: Loose[] = [...pincodeRecords, ...deliveryRecords].map((record) => {
    const branch = record.branch as unknown as Loose | null;
    const delivery = "name" in record;
    return { ...record, areaName: delivery ? record.name : record.areaName, zone: delivery ? record.zone : record.areaCode,
      serviceTypes: record.serviceTypes?.length ? record.serviceTypes : ["standard"], city: delivery ? record.city : branch?.city, state: delivery ? record.state : branch?.state };
  });
  const areas = records.filter((record) => {
    const branch = record.branch as unknown as Loose | null;
    return branch && typeof branch === "object" && branch.active === true && !branch.archivedAt;
  }).map((record) => {
    const branch = record.branch as unknown as Loose;
    return {
      areaCode: record.areaCode, areaName: record.areaName, zone: record.zone,
      branch: { code: String(branch.code), name: String(branch.name) }, city: String(record.city ?? branch.city), state: String(record.state ?? branch.state),
      serviceTypes: record.serviceTypes, codAvailable: record.codAvailable, pickupAvailable: record.pickupAvailable,
      deliveryDays: record.deliveryDays, restrictions: record.remarks || "No additional restrictions recorded",
    };
  });
  return { pinCode, serviceable: areas.length > 0, areas, message: areas.length ? "Active serviceability records found in your authorized scope." : "No active serviceability record covers this PIN code in your authorized scope." };
}

/** Public-safe serviceability: no employee, customer, address or contact fields. */
export async function checkPincodeServiceability(pinCode: string) {
  if (!/^\d{6}$/.test(pinCode)) throw new ValidationError("Enter a 6-digit PIN code");
  const [pincodeRecords, deliveryRecords] = await Promise.all([
    PincodeServiceability.find({ pinCode, active: true, archivedAt: { $exists: false } }).populate("branch", "city state active archivedAt").limit(50).lean(),
    DeliveryArea.find({ pinCode, active: true, archivedAt: { $exists: false } }).populate("branch", "city state active archivedAt").limit(50).lean(),
  ]);
  const records: Loose[] = [...pincodeRecords, ...deliveryRecords].map((record) => {
    const branch = record.branch as unknown as Loose | null; const delivery = "name" in record;
    return { ...record, areaName: delivery ? record.name : record.areaName, serviceTypes: record.serviceTypes?.length ? record.serviceTypes : ["standard"], city: delivery ? record.city : branch?.city, state: delivery ? record.state : branch?.state, branch };
  });
  const available = records.filter((record) => {
    const branch = record.branch as unknown as Loose | null;
    return branch && typeof branch === "object" && branch.active === true && !branch.archivedAt;
  });
  return {
    pinCode, serviceable: available.length > 0,
    areas: available.map((record) => ({ areaCode: record.areaCode, areaName: record.areaName, serviceTypes: record.serviceTypes, codAvailable: record.codAvailable, pickupAvailable: record.pickupAvailable, deliveryDays: record.deliveryDays, city: record.city, state: record.state })),
    message: available.length ? "Serviceability is configured for this PIN code. Confirm the exact address and timing with the branch before booking." : "No active serviceability record covers this PIN code. Contact YCS for a manual review; this is not a guarantee of refusal.",
  };
}
