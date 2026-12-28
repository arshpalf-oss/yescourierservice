import { type ClientSession, type Model } from "mongoose";
import { Branch } from "@/models/core";
import { Manifest, Shipment } from "@/models/operations";
import { HouseholdGoodsBooking, LoadIntimation } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema, householdGoodsSchema, householdGoodsStatusSchema, loadIntimationSchema, loadIntimationStatusSchema } from "@/lib/validation/schemas";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess, canAccessBranch } from "@/lib/auth/scope";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";
import { branchForMutation } from "@/lib/domain/masters";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog, notify } from "@/lib/security/audit";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { idempotentScan, payloadHash } from "@/lib/domain/idempotency";
import { getSettings } from "@/lib/domain/settings";
import { isCentAmount } from "@/lib/money";

type Loose = Record<string, any>;
type ListInput = z.infer<typeof adminListSchema>;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function registerFilter(actor: ActorContext, input: ListInput, fields: string[], search: string[]) {
  const filter: Loose = anyBranchScope(await scopeBranchIds(actor), fields);
  const and: Loose[] = [];
  if (input.id) and.push({ _id: input.id });
  if (input.branchId) {
    await branchForMutation(actor, input.branchId);
    and.push({ $or: fields.map((field) => ({ [field]: input.branchId })) });
  }
  if (input.status) and.push({ status: input.status });
  if (input.q) and.push({ $or: search.map((field) => ({ [field]: new RegExp(escape(input.q ?? ""), "i") })) });
  if (and.length) filter.$and = and;
  return filter;
}

export async function listRegister(model: Model<any>, actor: ActorContext, input: ListInput, fields: string[], search: string[], populate = "", extraFilters: Loose[] = []) {
  const filter = await registerFilter(actor, input, fields, search);
  if (extraFilters.length) filter.$and = [...(filter.$and ?? []), ...extraFilters];
  const query = model.find(filter).sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit);
  if (populate) query.populate(populate);
  const [records, total] = await Promise.all([query.lean(), model.countDocuments(filter)]);
  return { records, total, page: input.page, pages: Math.ceil(total / input.limit) };
}

async function replay(model: Model<any>, key: string | undefined, hash: string, actor: ActorContext, session?: ClientSession) {
  if (!key) return null;
  const query = model.findOne({ idempotencyKey: key });
  if (session) query.session(session);
  const existing = await query.lean();
  if (!existing) return null;
  const record = existing as Loose;
  if (String(record.createdBy) !== actor.userId || record.idempotencyRequestHash !== hash) throw new ConflictError("Idempotency key replay does not match the original request");
  const branchId = String(record.branch ?? record.origin);
  await branchForMutation(actor, branchId, session);
  return record;
}

export async function createRegister(model: Model<any>, input: Loose, actor: ActorContext, branchId: string, entityType: string, action: string, build: (session: ClientSession) => Promise<Loose>, afterCreate?: (record: Loose, session: ClientSession) => Promise<void>) {
  const hash = payloadHash(input);
  const existing = await replay(model, input.idempotencyKey, hash, actor);
  if (existing) return { record: existing, duplicate: true };
  try {
    return await withTransaction(async (session) => {
      const raced = await replay(model, input.idempotencyKey, hash, actor, session);
      if (raced) return { record: raced, duplicate: true };
      await branchForMutation(actor, branchId, session);
      const data = await build(session);
      const [record] = await model.create([{ ...data, createdBy: actor.userId, ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey, idempotencyRequestHash: hash } : {}) }], { session });
      if (!record) throw new ConflictError(`${entityType} could not be created`);
      await auditLog(actor, { action, entityType, entityId: String(record._id), newValue: data, reason: input.reason, branchId }, session);
      if (afterCreate) await afterCreate(record.toObject() as Loose, session);
      return { record, duplicate: false };
    });
  } catch (error: unknown) {
    if (input.idempotencyKey && typeof error === "object" && error && "code" in error && error.code === 11000) {
      const raced = await replay(model, input.idempotencyKey, hash, actor);
      if (raced) return { record: raced, duplicate: true };
    }
    throw error;
  }
}

export async function visibleRecord(model: Model<any>, id: string, actor: ActorContext, fields: string[]) {
  const record = await model.findById(id).lean() as Loose | null;
  if (!record) throw new NotFoundError("Record");
  const branches = await Branch.find({ _id: { $in: fields.map((field) => record[field]).filter(Boolean) } }).lean();
  if (!branches.length || !branches.some((branch) => canAccessBranch(actor, branch))) throw new ForbiddenError("This record is outside your assigned locations");
  if (actor.activeBranchId && !fields.some((field) => String(record[field]) === actor.activeBranchId)) throw new ForbiddenError("This record is outside the active location filter");
  return record;
}

export async function createLoadIntimation(input: z.infer<typeof loadIntimationSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.loadIntimationManage);
  return createRegister(LoadIntimation, input, actor, input.originBranchId, "LoadIntimation", "load_intimation.created", async (session) => {
    const [origin, destination] = await Promise.all([
      Branch.findOne({ _id: input.originBranchId, active: true, archivedAt: { $exists: false } }).session(session).lean(),
      Branch.findOne({ _id: input.destinationBranchId, active: true, archivedAt: { $exists: false } }).session(session).lean(),
    ]);
    if (!origin || !destination) throw new NotFoundError("Active origin or destination");
    assertBranchAccess(actor, origin);
    let manifest: Loose | null = null;
    if (input.manifestId) {
      manifest = await Manifest.findById(input.manifestId).session(session).lean() as Loose | null;
      if (!manifest || String(manifest.origin) !== input.originBranchId || String(manifest.destination) !== input.destinationBranchId) throw new ValidationError("Select a manifest matching the intimation route");
    }
    const settings = await getSettings();
    const intimationNumber = await nextFormattedNumber(settings.operations.loadPrefix, "load-intimation", session);
    const data = { intimationNumber, manifest: input.manifestId, origin: origin._id, destination: destination._id, vehicleRegistration: input.vehicleRegistration?.toUpperCase(), vehicleType: input.vehicleType,
      transporterName: input.transporterName, lrNumber: input.lrNumber, lrDate: input.lrDate ? new Date(`${input.lrDate}T00:00:00+05:30`) : undefined, sealNumber: input.sealNumber, driverName: input.driverName, driverPhone: input.driverPhone,
      expectedDeparture: input.expectedDeparture ? new Date(input.expectedDeparture) : undefined, expectedArrival: input.expectedArrival ? new Date(input.expectedArrival) : undefined,
      notes: input.notes, status: "draft", version: 0, history: [{ status: "draft", at: new Date(), actor: actor.userId, note: input.reason }] };
    return data;
  }, async (record, session) => {
    await notify({ branchId: String(record.destination), type: "load_intimation.created", title: `Load intimation ${record.intimationNumber}`, body: "A draft load intimation requires review at the destination branch.", entityType: "LoadIntimation", entityId: String(record._id), entityUrl: `/admin/load-intimation?id=${String(record._id)}`, dedupeKey: `load:${String(record._id)}:created` }, session);
  });
}

export async function listLoadIntimations(actor: ActorContext, input: ListInput) {
  assertPermission(actor, PERMISSIONS.loadIntimationView);
  return listRegister(LoadIntimation, actor, input, ["origin", "destination"], ["intimationNumber", "vehicleRegistration", "driverName"], "origin destination manifest");
}

export async function updateLoadIntimationStatus(id: string, input: z.infer<typeof loadIntimationStatusSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.loadIntimationManage);
  const initial = await LoadIntimation.findById(id).select("origin destination").lean();
  if (!initial) throw new NotFoundError("Load intimation");
  const destinationAction = ["acknowledged", "arrived", "closed"].includes(input.status);
  const operatingBranchId = String(destinationAction ? initial.destination : initial.origin);
  await branchForMutation(actor, operatingBranchId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "load_intimation", entityId: id, action: "status", branchId: operatingBranchId, payload: input }, async (session) => {
    const record = await LoadIntimation.findById(id).session(session);
    if (!record) throw new NotFoundError("Load intimation");
    await branchForMutation(actor, operatingBranchId, session);
    const allowed: Record<string, string[]> = {
      draft: ["submitted", "shared", "cancelled"], submitted: ["acknowledged", "shared", "departed", "cancelled"], acknowledged: ["departed", "closed"],
      shared: ["departed", "cancelled"], departed: ["arrived", "closed"], arrived: ["closed"], closed: [], cancelled: [],
    };
    if (!allowed[record.status]?.includes(input.status)) throw new ConflictError(`Cannot move load intimation from ${record.status} to ${input.status}`);
    if (input.actualDeparture && input.status !== "departed" || input.actualArrival && input.status !== "arrived") throw new ValidationError("Actual timestamps must match the departure or arrival transition");
    const set: Loose = { status: input.status };
    if (input.status === "departed") set.actualDeparture = input.actualDeparture ? new Date(input.actualDeparture) : new Date();
    if (input.status === "arrived") set.actualArrival = input.actualArrival ? new Date(input.actualArrival) : new Date();
    const departure = set.actualDeparture ?? record.actualDeparture; const arrival = set.actualArrival ?? record.actualArrival;
    if (departure && arrival && new Date(arrival).getTime() < new Date(departure).getTime()) throw new ValidationError("Actual arrival cannot precede actual departure");
    const updated = await LoadIntimation.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, { $set: set, $push: { history: { status: input.status, at: new Date(), actor: actor.userId, note: input.reason } }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("Load intimation changed concurrently");
    await auditLog(actor, { action: "load_intimation.status_changed", entityType: "LoadIntimation", entityId: id, oldValue: { status: record.status }, newValue: set, reason: input.reason, branchId: operatingBranchId }, session);
    const notificationBranchId = String(operatingBranchId === String(record.origin) ? record.destination : record.origin);
    await notify({ branchId: notificationBranchId, type: `load_intimation.${input.status}`, title: `Load intimation ${record.intimationNumber} ${input.status.replaceAll("_", " ")}`, body: "The load intimation status changed. Open the authorized register for details.", entityType: "LoadIntimation", entityId: id, entityUrl: `/admin/load-intimation?id=${id}`, dedupeKey: `load:${id}:${input.status}:${updated.version}` }, session);
    return updated.toObject() as Loose;
  });
}

function householdQuote(input: z.infer<typeof householdGoodsSchema>, settings: Awaited<ReturnType<typeof getSettings>>) {
  const config = settings.householdGoods;
  if (!config.enabled) throw new ForbiddenError("Household Goods booking is disabled in Settings");
  const declaredTotal = input.inventory.reduce((sum, item) => sum + item.declaredValue, 0);
  if (!isCentAmount(declaredTotal) || declaredTotal > config.maxDeclaredValue) throw new ValidationError("Declared inventory value exceeds the configured limit or uses invalid precision");
  if (config.allowedCategories.length && input.inventory.some((item) => !config.allowedCategories.some((category) => item.description.toLowerCase().includes(category.toLowerCase())))) throw new ValidationError("Inventory contains a category outside the configured Household Goods policy");
  const days = input.pickupDate && input.deliveryDate ? Math.max(0, Math.ceil((new Date(`${input.deliveryDate}T00:00:00+05:30`).getTime() - new Date(`${input.pickupDate}T00:00:00+05:30`).getTime()) / 86400000)) : 0;
  const packingCharge = input.packingRequired ? config.packingCharge : 0;
  const storageCharge = input.storageRequired ? days * config.storageChargePerDay : 0;
  const amount = Math.round((config.baseCharge + packingCharge + storageCharge) * 100) / 100;
  if (!isCentAmount(amount) || !isCentAmount(packingCharge) || !isCentAmount(storageCharge)) throw new ConflictError("Configured Household Goods charges must use cent precision");
  return { amount, declaredTotal, storageDays: days, configurationSnapshot: { ...config, calculatedAt: new Date().toISOString(), quote: { baseCharge: config.baseCharge, packingCharge, storageDays: days, storageChargePerDay: config.storageChargePerDay, storageCharge, declaredTotal, total: amount } } };
}

export async function createHouseholdGoodsBooking(input: z.infer<typeof householdGoodsSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.householdGoodsManage);
  return createRegister(HouseholdGoodsBooking, input, actor, input.originBranchId, "HouseholdGoodsBooking", "household_goods.created", async (session) => {
    const [origin, destination] = await Promise.all([Branch.findOne({ _id: input.originBranchId, active: true }).session(session).lean(), Branch.findOne({ _id: input.destinationBranchId, active: true }).session(session).lean()]);
    if (!origin || !destination) throw new NotFoundError("Active origin or destination");
    assertBranchAccess(actor, origin);
    if (input.shipmentId) {
      const shipment = await Shipment.findById(input.shipmentId).session(session).lean();
      if (!shipment || String(shipment.originBranch) !== input.originBranchId) throw new ValidationError("Select a shipment belonging to the Household Goods origin");
    }
    const settings = await getSettings();
    const quote = householdQuote(input, settings);
    const bookingNumber = await nextFormattedNumber(settings.operations.householdPrefix, "household-goods", session);
    return { bookingNumber, shipment: input.shipmentId, customerName: input.customerName, customerMobile: input.customerMobile, customerEmail: input.customerEmail || undefined, origin: origin._id, destination: destination._id,
      pickupAddress: input.pickupAddress, deliveryAddress: input.deliveryAddress, pickupDate: input.pickupDate ? new Date(`${input.pickupDate}T00:00:00+05:30`) : undefined, deliveryDate: input.deliveryDate ? new Date(`${input.deliveryDate}T00:00:00+05:30`) : undefined,
      inventory: input.inventory, packingRequired: input.packingRequired, storageRequired: input.storageRequired, insuranceRequired: input.insuranceRequired, specialInstructions: input.specialInstructions,
      status: "draft", quotedAmount: quote.amount, configurationSnapshot: quote.configurationSnapshot, version: 0 };
  });
}

export async function listHouseholdGoodsBookings(actor: ActorContext, input: ListInput) {
  assertPermission(actor, PERMISSIONS.householdGoodsView);
  return listRegister(HouseholdGoodsBooking, actor, input, ["origin", "destination"], ["bookingNumber", "customerName", "customerMobile"], "origin destination shipment");
}

export async function updateHouseholdGoodsStatus(id: string, input: z.infer<typeof householdGoodsStatusSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.householdGoodsManage);
  const initial = await HouseholdGoodsBooking.findById(id).select("origin").lean();
  if (!initial) throw new NotFoundError("Household Goods booking");
  const branchId = String(initial.origin); await branchForMutation(actor, branchId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "household_goods", entityId: id, action: "status", branchId, payload: input }, async (session) => {
    const record = await HouseholdGoodsBooking.findById(id).session(session);
    if (!record) throw new NotFoundError("Household Goods booking");
    await branchForMutation(actor, branchId, session);
    const allowed: Record<string, string[]> = { draft: ["confirmed", "cancelled"], confirmed: ["in_transit", "cancelled"], in_transit: ["delivered"], delivered: [], cancelled: [] };
    if (!allowed[record.status]?.includes(input.status)) throw new ConflictError(`Cannot move Household Goods booking from ${record.status} to ${input.status}`);
    if (input.status === "delivered" && record.shipment) {
      const shipment = await Shipment.findById(record.shipment).session(session).lean();
      if (!shipment || shipment.currentStatus !== "delivered") throw new ConflictError("The linked shipment must be delivered before completing this booking");
    }
    const updated = await HouseholdGoodsBooking.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, { $set: { status: input.status }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("Household Goods booking changed concurrently");
    await auditLog(actor, { action: "household_goods.status_changed", entityType: "HouseholdGoodsBooking", entityId: id, oldValue: { status: record.status }, newValue: { status: input.status }, reason: input.reason, branchId }, session);
    return updated.toObject() as Loose;
  });
}

export async function getLoadIntimation(id: string, actor: ActorContext) { assertPermission(actor, PERMISSIONS.loadIntimationView); return visibleRecord(LoadIntimation, id, actor, ["origin", "destination"]); }
export async function getHouseholdGoodsBooking(id: string, actor: ActorContext) { assertPermission(actor, PERMISSIONS.householdGoodsView); return visibleRecord(HouseholdGoodsBooking, id, actor, ["origin", "destination"]); }
