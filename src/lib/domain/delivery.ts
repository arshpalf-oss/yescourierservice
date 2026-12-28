import type { ClientSession } from "mongoose";
import { Branch, User, Vehicle } from "@/models/core";
import { Shipment, type IShipment } from "@/models/operations";
import { DeliveryProof, DeliveryRun, DeliveryRunItem, FailedDeliveryAttempt, type IDeliveryRun } from "@/models/delivery";
import { CashCollection } from "@/models/finance";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { deliveryRunCreateSchema, riderDeliverSchema, riderFailSchema, riderReturnSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertActiveAssignedBranchAccess, assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";
import { getSettings } from "@/lib/domain/settings";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { idempotentScan, payloadHash, type DeviceContext } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { appendShipmentEvent } from "@/lib/domain/events";
import { createException } from "@/lib/domain/exceptions";
import { scanPresentation } from "@/lib/domain/scan-presenter";
import { providers } from "@/lib/integrations/providers";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { reduceAccountBalance } from "@/lib/domain/ledger";
import { assertProofAttachment } from "@/lib/domain/documents";
import { isCentAmount } from "@/lib/money";
import { deliveryRunMutationProjection } from "@/lib/domain/delivery-dto";

async function runForUpdate(id: string, session: ClientSession) {
  const run = await DeliveryRun.findById(id).session(session);
  if (!run) throw new NotFoundError("Delivery run");
  return run;
}

async function branchForRun(run: IDeliveryRun & { _id: unknown }, session: ClientSession) {
  const branch = await Branch.findOne({ _id: run.branch, active: true, archivedAt: { $exists: false } }).session(session).lean();
  if (!branch) throw new NotFoundError("Active delivery branch");
  return branch;
}

async function refreshRunCompletion(runId: string, session: ClientSession) {
  const items = await DeliveryRunItem.find({ run: runId }).session(session).lean();
  if (!items.length) return;
  const finalized = items.filter((item) => ["delivered", "returned", "cancelled"].includes(item.status)).length;
  if (finalized === items.length) {
    await DeliveryRun.updateOne({ _id: runId, status: { $nin: ["reconciled", "cancelled"] } }, { $set: { status: "completed", completionStatus: "complete" }, $inc: { version: 1 } }, { session });
  }
}

export async function assignShipmentsToRunInternal(runId: string, shipmentIds: string[], actor: ActorContext, session: ClientSession, idempotencyKey: string, ruleOverrideReason?: string) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  const run = await runForUpdate(runId, session);
  const branch = await branchForRun(run, session);
  assertBranchAccess(actor, branch);
  if (!["draft", "assigned"].includes(run.status)) throw new ConflictError("Parcels can only be assigned to a draft or assigned run");
  const rider = await User.findOne({ _id: run.rider, active: true, role: "delivery_rider", branchIds: branch._id }).session(session).lean();
  if (!rider) throw new ForbiddenError("The selected rider is not active at this branch");
  if (!branch.capabilities.includes("delivery_branch")) throw new ForbiddenError("Location is not enabled for delivery runs");
  const settings = await getSettings();
  const uniqueIds = [...new Set(shipmentIds)];
  const results = [];
  for (const shipmentId of uniqueIds) {
    const shipment = await Shipment.findById(shipmentId).session(session);
    if (!shipment) throw new NotFoundError("Shipment");
    if (String(shipment.currentBranch) !== String(branch._id) || String(shipment.destinationBranch) !== String(branch._id)) throw new ConflictError(`${shipment.awbNumber} is not at its destination delivery branch`);
    if (!["received_at_destination_branch", "delivery_attempt_failed", "held_at_branch"].includes(shipment.currentStatus)) throw new ConflictError(`${shipment.awbNumber} is not eligible for delivery assignment`);
    const canOverrideRules = settings.delivery.overrideRoles.includes(actor.role);
    const enforceRule = (violated: boolean, message: string) => {
      if (!violated) return;
      if (canOverrideRules && ruleOverrideReason?.trim()) return;
      if (canOverrideRules) throw new ValidationError(`${message}. An override reason is required for your role`);
      throw new ConflictError(message);
    };
    enforceRule(shipment.deliveryAttemptCount > 0 && shipment.deliveryAttemptCount >= settings.delivery.maxDeliveryAttempts, `${shipment.awbNumber} reached the maximum delivery attempts; hold, return or authorize an override`);
    if (shipment.currentStatus === "held_at_branch") {
      const heldHours = (Date.now() - shipment.currentCustody.since.getTime()) / 3_600_000;
      enforceRule(heldHours > settings.delivery.maxBranchHoldHours, `${shipment.awbNumber} exceeded the branch-hold limit`);
    }
    if (shipment.deliveryAttemptCount > 0) {
      const latestFailure = await FailedDeliveryAttempt.findOne({ shipment: shipment._id }).sort({ attemptNumber: -1 }).session(session).lean();
      if (latestFailure) {
        const elapsedHours = (Date.now() - latestFailure.attemptedAt.getTime()) / 3_600_000;
        enforceRule(elapsedHours < settings.delivery.reattemptIntervalHours, `${shipment.awbNumber} is inside the configured reattempt interval`);
      }
    }
    const updated = await transitionShipment({
      shipment, actor, toStatus: "assigned_for_delivery", eventType: "delivery.assigned", session, branchId: String(branch._id), branchName: `${branch.name} (${branch.code})`,
      custodyType: "branch", custodyId: String(branch._id), description: `Parcel assigned to delivery run ${run.runNumber}`, customerMessage: "Parcel assigned for delivery",
      idempotencyKey: `${idempotencyKey}:assign:${shipmentId}`, reason: ruleOverrideReason, metadata: { deliveryRunId: runId, locationCity: branch.city },
      conditions: { currentBranch: branch._id, activeDeliveryRun: null, activeManifest: null, activeBagOrContainer: null, currentStatus: shipment.currentStatus },
      set: { activeDeliveryRun: run._id },
    });
    await DeliveryRunItem.create([{ run: run._id, shipment: shipment._id, awbNumber: shipment.awbNumber, status: "assigned" }], { session });
    results.push({ shipmentId, awbNumber: shipment.awbNumber, status: updated.currentStatus });
  }
  if (uniqueIds.length) await DeliveryRun.updateOne({ _id: run._id, status: { $in: ["draft", "assigned"] } }, { $set: { status: "assigned" }, $inc: { version: 1 } }, { session });
  await auditLog(actor, { action: "delivery_run.shipments_assigned", entityType: "DeliveryRun", entityId: runId, newValue: { runNumber: run.runNumber, shipments: results }, reason: ruleOverrideReason, branchId: String(branch._id) }, session);
  return results;
}

async function replayDeliveryRunCreation(input: z.infer<typeof deliveryRunCreateSchema>, actor: ActorContext, requestHash: string) {
  if (!input.idempotencyKey) return null;
  const existing = await DeliveryRun.findOne({ idempotencyKey: input.idempotencyKey }).lean();
  if (!existing) return null;
  if (String(existing.createdBy) !== actor.userId || existing.idempotencyRequestHash !== requestHash) throw new ConflictError("Delivery-run idempotency key replay does not match the original request");
  const existingBranch = await Branch.findById(existing.branch).lean();
  if (!existingBranch) throw new NotFoundError("Delivery run branch");
  assertBranchAccess(actor, existingBranch);
  const items = await DeliveryRunItem.find({ run: existing._id }).sort({ createdAt: 1 }).lean();
  return { data: deliveryRunMutationProjection(existing, items), duplicate: true };
}

export async function createDeliveryRun(input: z.infer<typeof deliveryRunCreateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  const requestHash = payloadHash(input);
  const existing = await replayDeliveryRunCreation(input, actor, requestHash);
  if (existing) return existing;
  const settings = await getSettings();
  try {
    return await withTransaction(async (session) => {
    const [branch, rider] = await Promise.all([
      Branch.findOne({ _id: input.branchId, active: true }).session(session), User.findOne({ _id: input.riderId, active: true, role: "delivery_rider", branchIds: input.branchId }).session(session),
    ]);
    if (!branch || !rider) throw new NotFoundError("Active branch or assigned rider");
    assertBranchAccess(actor, branch);
    if (input.vehicleId) {
      const vehicle = await Vehicle.findOne({ _id: input.vehicleId, branch: branch._id, active: true, archivedAt: { $exists: false } }).session(session).lean();
      if (!vehicle) throw new ValidationError("Select an active vehicle assigned to the delivery branch");
    }
    const runNumber = await nextFormattedNumber(settings.operations.runPrefix, "delivery-run", session);
    const [run] = await DeliveryRun.create([{ runNumber, idempotencyKey: input.idempotencyKey, idempotencyRequestHash: input.idempotencyKey ? requestHash : undefined, branch: branch._id, date: new Date(`${input.date}T00:00:00+05:30`), rider: rider._id, vehicle: input.vehicleId, status: "draft", createdBy: actor.userId }], { session });
    if (!run) throw new ConflictError("Delivery run could not be created");
    const items = await assignShipmentsToRunInternal(String(run._id), input.shipmentIds, actor, session, input.idempotencyKey ?? `create:${runNumber}`, input.ruleOverrideReason);
      await auditLog(actor, { action: "delivery_run.created", entityType: "DeliveryRun", entityId: String(run._id), newValue: { runNumber, rider: rider.name, date: input.date, itemCount: items.length }, branchId: String(branch._id) }, session);
      return { data: deliveryRunMutationProjection(run, items), duplicate: false };
    });
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      const replay = await replayDeliveryRunCreation(input, actor, requestHash);
      if (replay) return replay;
    }
    throw error;
  }
}

export async function assignShipmentsToDeliveryRun(runId: string, input: { shipmentIds: string[]; idempotencyKey: string; ruleOverrideReason?: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  const initial = await DeliveryRun.findById(runId).lean();
  if (!initial) throw new NotFoundError("Delivery run");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "delivery_run", entityId: runId, action: "assign", branchId: String(initial.branch), payload: input, ...device }, (session) => assignShipmentsToRunInternal(runId, input.shipmentIds, actor, session, input.idempotencyKey, input.ruleOverrideReason).then((items) => ({ items, runId, message: `${items.length} parcels assigned` })));
}

export async function handoverDeliveryRunInternal(runId: string, shipmentIds: string[], actor: ActorContext, session: ClientSession, idempotencyKey: string) {
  assertPermission(actor, PERMISSIONS.deliveryHandover);
  const run = await runForUpdate(runId, session);
  const branch = await branchForRun(run, session);
  assertBranchAccess(actor, branch);
  if (!["assigned", "handed_over"].includes(run.status)) throw new ConflictError("Run is not ready for handover");
  const rider = await User.findOne({ _id: run.rider, active: true, role: "delivery_rider", branchIds: branch._id }).session(session).lean();
  if (!rider) throw new ForbiddenError("Assigned rider is not active at this branch");
  const ids = [...new Set(shipmentIds)];
  let lastStatus: ShipmentStatus = "assigned_for_delivery";
  for (const shipmentId of ids) {
    const [shipment, item] = await Promise.all([Shipment.findById(shipmentId).session(session), DeliveryRunItem.findOne({ run: run._id, shipment: shipmentId }).session(session)]);
    if (!shipment || !item) throw new NotFoundError("Run shipment assignment");
    if (String(shipment.activeDeliveryRun) !== runId || shipment.currentStatus !== "assigned_for_delivery" || item.status !== "assigned") throw new ConflictError(`${shipment.awbNumber} is not pending handover in this run`);
    const handedItem = await DeliveryRunItem.findOneAndUpdate({ _id: item._id, status: "assigned" }, { $set: { status: "handed_over", handoverAt: new Date() } }, { new: true, session });
    if (!handedItem) throw new ConflictError("Handover item changed concurrently");
    const now = new Date();
    const custody = { type: "rider", id: rider._id, name: rider.name, since: now };
    const updated = await Shipment.findOneAndUpdate({ _id: shipment._id, currentStatus: "assigned_for_delivery", activeDeliveryRun: run._id, version: shipment.version }, { $set: { currentCustody: custody }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("Shipment custody changed concurrently");
    await appendShipmentEvent({ shipment: updated, actor, eventType: "delivery.handed_over", fromStatus: "assigned_for_delivery", toStatus: "assigned_for_delivery", locationId: String(branch._id), locationCity: branch.city,
      description: `Parcel handed over for run ${run.runNumber}`, customerMessage: "Parcel handed to the delivery rider", publicSafe: true,
      metadata: { deliveryRunId: runId }, idempotencyKey: `${idempotencyKey}:handover:${shipmentId}` }, session);
    await auditLog(actor, { action: "delivery.handover", entityType: "Shipment", entityId: shipmentId, oldValue: { custody: shipment.currentCustody }, newValue: { custody }, branchId: String(branch._id) }, session);
    lastStatus = updated.currentStatus as ShipmentStatus;
  }
  const items = await DeliveryRunItem.find({ run: run._id }).session(session).lean();
  const allHanded = items.length > 0 && items.every((item) => item.handoverAt || ["delivered", "returned", "cancelled"].includes(item.status));
  await DeliveryRun.updateOne({ _id: run._id }, { $set: { handoverStatus: allHanded ? "complete" : "partial", status: allHanded ? "handed_over" : run.status }, $inc: { version: 1 } }, { session });
  return { status: lastStatus, runStatus: allHanded ? "handed_over" : run.status, handedOver: ids.length, totalItems: items.length };
}

export async function handoverDeliveryRun(runId: string, input: { shipmentIds: string[]; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.deliveryHandover);
  const initial = await DeliveryRun.findById(runId).lean();
  if (!initial) throw new NotFoundError("Delivery run");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "delivery_run", entityId: runId, action: "handover", branchId: String(initial.branch), payload: input, ...device }, async (session) => ({ ...(await handoverDeliveryRunInternal(runId, input.shipmentIds, actor, session, input.idempotencyKey)), message: "Handover scan recorded" }));
}

async function riderRunAndItem(shipmentId: string, actor: ActorContext, session: ClientSession) {
  if (actor.role !== "delivery_rider") throw new ForbiddenError("This action is restricted to the assigned delivery rider");
  assertPermission(actor, PERMISSIONS.riderDelivery);
  const shipment = await Shipment.findById(shipmentId).session(session);
  if (!shipment) throw new NotFoundError("Shipment");
  if (!shipment.activeDeliveryRun) throw new ForbiddenError("Shipment is not currently assigned to you");
  const run = await DeliveryRun.findById(shipment.activeDeliveryRun).session(session);
  if (!run || String(run.rider) !== actor.userId) throw new ForbiddenError("Shipment is not assigned to your rider account");
  const item = await DeliveryRunItem.findOne({ run: run._id, shipment: shipment._id }).session(session);
  if (!item) throw new ForbiddenError("Shipment is not assigned to your rider account");
  const branch = await branchForRun(run, session);
  // Explicit rider/run/item assignment authorizes rider work; the admin location
  // preference must not hide or redirect an assigned delivery run.
  assertActiveAssignedBranchAccess(actor, branch);
  if (String(shipment.currentBranch) !== String(branch._id)) throw new ConflictError("Shipment branch and delivery run do not match");
  return { shipment, run, item, branch };
}

async function shipmentScanContext(shipmentId: string) {
  const shipment = await Shipment.findById(shipmentId).lean();
  if (!shipment) throw new NotFoundError("Shipment");
  return { shipment, branchId: String(shipment.currentBranch) };
}

async function collectDeliveryDue(
  shipment: IShipment & { _id: unknown }, input: z.infer<typeof riderDeliverSchema>,
  actor: ActorContext, branchId: string, session: ClientSession,
) {
  const paymentType = String(shipment.paymentSnapshot?.paymentType ?? "");
  if (!["cod", "pending_manual"].includes(paymentType)) return null;
  const due = Number(shipment.paymentSnapshot?.amountDue ?? 0);
  const paid = Number(shipment.paymentSnapshot?.amountPaid ?? 0);
  const codAmount = Number(shipment.paymentSnapshot?.codAmount ?? 0);
  const bookingAmount = Number(shipment.paymentSnapshot?.bookingAmount ?? shipment.pricingSnapshot?.total ?? 0);
  if (![due, paid, codAmount, bookingAmount].every(isCentAmount) || due < 0 || paid < 0) throw new ConflictError("Delivery payment snapshot is invalid or uses sub-cent precision; finance must reconcile the booking before delivery");
  if (shipment.invoice) throw new ConflictError("This shipment is invoiced; delivery collection must be recorded against its invoice");
  const customerId = shipment.customerAccountSnapshot?.customerId ? String(shipment.customerAccountSnapshot.customerId) : undefined;
  if (paymentType === "cod" && (!customerId || codAmount <= 0)) throw new ConflictError("COD customer account or amount is missing; finance must reconcile the booking before delivery");
  const expectedTotal = Math.round((bookingAmount + (paymentType === "cod" ? codAmount : 0)) * 100) / 100;
  if (Math.round((paid + due) * 100) !== Math.round(expectedTotal * 100)) throw new ConflictError("Shipment paid, due, booking, and COD amounts do not reconcile");
  const activeCollections = await CashCollection.find({ shipment: shipment._id, status: { $ne: "cancelled" } }).session(session);
  if (due === 0) {
    const settled = activeCollections.length === 1 ? activeCollections[0] : undefined;
    if (shipment.paymentSnapshot?.collectionStatus !== "collected" || !settled || !isCentAmount(settled.amount) || !["collected", "remitted", "reconciled"].includes(settled.status) ||
      Math.round(settled.amount * 100) !== Math.round(paid * 100) || Math.round(paid * 100) !== Math.round(expectedTotal * 100)) {
      throw new ConflictError("Shipment is marked as having no delivery due, but its settled collection does not reconcile; finance review is required");
    }
    return null;
  }
  if (!input.paymentMode) throw new ValidationError("Select how the recipient paid the outstanding collection");
  if (input.paymentMode !== "cash" && (!input.paymentReference || input.paymentReference.trim().length < 3)) {
    throw new ValidationError("A payment reference is required for UPI or bank collection");
  }
  if (activeCollections.length !== 1 || activeCollections[0]?.status !== "expected") throw new ConflictError("Exactly one active expected delivery collection is required; finance must reconcile duplicates, prior payments, or missing records before delivery");
  const collection = activeCollections[0];
  if (!collection) throw new ConflictError("Expected delivery collection is missing");
  if (collection.invoice) throw new ConflictError("Invoiced collections cannot be collected through rider delivery");
  if (!isCentAmount(collection.amount) || Math.round(collection.amount * 100) !== Math.round(due * 100)) throw new ConflictError(`Expected collection ${collection.collectionNumber} does not match the shipment amount due at cent precision`);
  const updated = await CashCollection.findOneAndUpdate({ _id: collection._id, status: "expected", amount: collection.amount }, {
    $set: { status: "collected", collectedBy: actor.userId, collectedAt: new Date(), branch: branchId,
      paymentMode: input.paymentMode, reference: input.paymentReference, reason: `${paymentType === "cod" ? "COD" : "Manual"} collection confirmed at delivery` },
  }, { new: true, session });
  if (!updated) throw new ConflictError("Delivery collection changed concurrently; delivery was not committed");
  if (paymentType === "cod" && customerId) await reduceAccountBalance(customerId, "codOutstanding", codAmount, session);
  const settled = await Shipment.findOneAndUpdate({ _id: shipment._id, version: shipment.version,
    "paymentSnapshot.amountDue": due, "paymentSnapshot.amountPaid": paid }, { $set: {
    "paymentSnapshot.amountDue": 0, "paymentSnapshot.amountPaid": Math.round((paid + due) * 100) / 100, "paymentSnapshot.collectionStatus": "collected",
  }, $inc: { version: 1 } }, { new: true, session });
  if (!settled) throw new ConflictError("Shipment payment snapshot changed concurrently; delivery and collection were not committed");
  await auditLog(actor, { action: "delivery.collection_recorded", entityType: "CashCollection", entityId: String(updated._id),
    oldValue: { status: "expected", branch: String(collection.branch), amount: collection.amount },
    newValue: { status: "collected", branch: branchId, amount: updated.amount, paymentMode: updated.paymentMode, shipmentAmountPaid: settled.paymentSnapshot.amountPaid }, branchId }, session);
  return updated;
}

export async function riderOutForDelivery(shipmentId: string, input: { idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.riderDelivery);
  if (actor.role !== "delivery_rider") throw new ForbiddenError("This action is restricted to delivery riders");
  await getShipmentForActor(shipmentId, actor);
  const { branchId } = await shipmentScanContext(shipmentId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "out_for_delivery", branchId, payload: input, ...device }, async (session) => {
    const { shipment, run, item, branch } = await riderRunAndItem(shipmentId, actor, session);
    if (!["handed_over", "in_progress"].includes(run.status) || item.status !== "handed_over" || !item.handoverAt) throw new ConflictError("Branch handover must be completed before out-for-delivery");
    const updated = await transitionShipment({ shipment, actor, toStatus: "out_for_delivery", eventType: "delivery.out_for_delivery", session, branchId: String(branch._id), branchName: actor.name,
      custodyType: "rider", custodyId: actor.userId, description: "Parcel marked out for delivery", customerMessage: "Parcel is out for delivery", idempotencyKey: input.idempotencyKey,
      metadata: { deliveryRunId: String(run._id), locationCity: branch.city }, conditions: { activeDeliveryRun: run._id, currentStatus: "assigned_for_delivery" } });
    await DeliveryRunItem.updateOne({ _id: item._id, status: "handed_over" }, { $set: { status: "out_for_delivery", outForDeliveryAt: new Date() } }, { session });
    await DeliveryRun.updateOne({ _id: run._id, status: "handed_over" }, { $set: { status: "in_progress" }, $inc: { version: 1 } }, { session });
    await auditLog(actor, { action: "rider.out_for_delivery", entityType: "Shipment", entityId: shipmentId, oldValue: { status: shipment.currentStatus }, newValue: { status: updated.currentStatus }, branchId: String(branch._id) }, session);
    return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), message: "Parcel is out for delivery" };
  });
}

export async function riderDeliver(shipmentId: string, input: z.infer<typeof riderDeliverSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.riderDelivery);
  if (actor.role !== "delivery_rider") throw new ForbiddenError("This action is restricted to delivery riders");
  await getShipmentForActor(shipmentId, actor);
  const settings = await getSettings();
  const proof = settings.delivery.proof;
  if (proof.signature || proof.photo) {
    if (!providers.storage.enabled) throw new ConflictError("Signature/photo proof is enabled but no storage provider is configured");
    if (proof.signature && !input.signatureStorageKey) throw new ValidationError("Signature proof is required by current settings");
    if (proof.photo && !input.photoStorageKey) throw new ValidationError("Photo proof is required by current settings");
  }
  if ((input.signatureStorageKey || input.photoStorageKey) && !providers.storage.enabled) throw new ForbiddenError("Proof media storage is disabled");
  if (proof.otp) throw new ConflictError("OTP proof requires a configured server-side OTP provider; browser assertions are not accepted");
  const { branchId } = await shipmentScanContext(shipmentId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "deliver", branchId, payload: input, ...device }, async (session) => {
    const { shipment, run, item, branch } = await riderRunAndItem(shipmentId, actor, session);
    if (shipment.currentStatus !== "out_for_delivery" || item.status !== "out_for_delivery") throw new ConflictError("Only an out-for-delivery parcel can be marked delivered");
    await assertProofAttachment(input.signatureStorageKey, shipmentId, "signature", actor, session);
    await assertProofAttachment(input.photoStorageKey, shipmentId, "photo", actor, session);
    const [proofRecord] = await DeliveryProof.create([{ shipment: shipment._id, run: run._id, rider: actor.userId, recipientName: input.recipientName, deliveredAt: new Date(), note: input.note,
      signatureStorageKey: input.signatureStorageKey, photoStorageKey: input.photoStorageKey, otpVerified: false, storageProvider: providers.storage.enabled ? "configured" : "disabled" }], { session });
    if (!proofRecord) throw new ConflictError("Delivery proof could not be created");
    const updated = await transitionShipment({ shipment, actor, toStatus: "delivered", eventType: "delivery.delivered", session, branchId: String(branch._id), branchName: input.recipientName,
      custodyType: "customer", custodyId: undefined, description: "Parcel delivered; recipient proof recorded", customerMessage: "Parcel delivered", idempotencyKey: input.idempotencyKey,
      metadata: { deliveryRunId: String(run._id), deliveryProofId: String(proofRecord._id), locationCity: branch.city }, conditions: { activeDeliveryRun: run._id, currentStatus: "out_for_delivery" },
      set: { deliveredAt: new Date(), exceptionState: "resolved" }, unset: { activeDeliveryRun: "" } });
    const collection = await collectDeliveryDue(updated, input, actor, String(branch._id), session);
    await DeliveryRunItem.updateOne({ _id: item._id, status: "out_for_delivery" }, { $set: { status: "delivered", completedAt: new Date(), proof: proofRecord._id, notes: input.note } }, { session });
    await refreshRunCompletion(String(run._id), session);
    await auditLog(actor, { action: "rider.delivered", entityType: "Shipment", entityId: shipmentId, oldValue: { status: shipment.currentStatus }, newValue: { status: updated.currentStatus, proofId: String(proofRecord._id) }, branchId: String(branch._id) }, session);
    return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), proofId: String(proofRecord._id), collectionId: collection ? String(collection._id) : undefined, deliveredAt: updated.deliveredAt, message: collection ? "Delivery completed; proof and payment collection saved" : "Delivery completed and proof saved" };
  });
}

export async function riderFail(shipmentId: string, input: z.infer<typeof riderFailSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.riderDelivery);
  if (actor.role !== "delivery_rider") throw new ForbiddenError("This action is restricted to delivery riders");
  await getShipmentForActor(shipmentId, actor);
  const settings = await getSettings();
  if (!settings.delivery.failedReasons.includes(input.reason)) throw new ValidationError("Select a configured failed-delivery reason");
  if (input.reason === "Other" && !input.note?.trim()) throw new ValidationError("A note is required for Other");
  const { branchId } = await shipmentScanContext(shipmentId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "fail", branchId, payload: input, ...device }, async (session) => {
    const { shipment, run, item, branch } = await riderRunAndItem(shipmentId, actor, session);
    if (shipment.currentStatus !== "out_for_delivery" || item.status !== "out_for_delivery") throw new ConflictError("Only an out-for-delivery parcel can record a failed attempt");
    const attemptNumber = shipment.deliveryAttemptCount + 1;
    if (attemptNumber > settings.delivery.maxDeliveryAttempts) throw new ConflictError("Maximum delivery attempts reached");
    const [failure] = await FailedDeliveryAttempt.create([{ shipment: shipment._id, run: run._id, rider: actor.userId, attemptNumber, reason: input.reason, note: input.note,
      outcome: input.outcome, attemptedAt: new Date(), location: branch._id, createdBy: actor.userId }], { session });
    if (!failure) throw new ConflictError("Failed-delivery attempt could not be recorded");
    const updated = await transitionShipment({ shipment, actor, toStatus: "delivery_attempt_failed", eventType: "delivery.failed", session, branchId: String(branch._id), branchName: actor.name,
      custodyType: "rider", custodyId: actor.userId, description: `Delivery attempt ${attemptNumber} unsuccessful`, customerMessage: "A delivery attempt was unsuccessful; the branch will coordinate the next step",
      reason: input.note, idempotencyKey: input.idempotencyKey, metadata: { deliveryRunId: String(run._id), failureId: String(failure._id), locationCity: branch.city, outcome: input.outcome },
      conditions: { activeDeliveryRun: run._id, currentStatus: "out_for_delivery", deliveryAttemptCount: shipment.deliveryAttemptCount },
      set: { deliveryAttemptCount: attemptNumber, exceptionState: input.outcome === "investigation" ? "investigation" : "open" } });
    await DeliveryRunItem.updateOne({ _id: item._id, status: "out_for_delivery" }, { $set: { status: "failed", failure: failure._id, notes: input.note } }, { session });
    if (input.outcome === "investigation") await createException({ type: "delivery_investigation", severity: "high", notes: input.note || input.reason, branchId: String(branch._id), shipmentId, awbNumber: shipment.awbNumber, ownerId: actor.userId }, actor, session);
    await auditLog(actor, { action: "rider.delivery_failed", entityType: "Shipment", entityId: shipmentId, oldValue: { status: shipment.currentStatus, attempts: shipment.deliveryAttemptCount }, newValue: { status: updated.currentStatus, attempts: attemptNumber, outcome: input.outcome }, reason: input.note || input.reason, branchId: String(branch._id) }, session);
    return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), attemptNumber, outcome: input.outcome, failureId: String(failure._id), message: "Failed attempt recorded. Return the parcel to the branch for reconciliation." };
  });
}

export async function returnDeliveryItemInternal(runId: string, shipmentId: string, disposition: "branch" | "hold", actor: ActorContext, session: ClientSession, note: string, idempotencyKey: string) {
  const shipment = await Shipment.findById(shipmentId).session(session);
  if (!shipment) throw new NotFoundError("Shipment");
  const run = await runForUpdate(runId, session);
  const branch = await branchForRun(run, session);
  const item = await DeliveryRunItem.findOne({ run: run._id, shipment: shipment._id }).session(session);
  if (!item) throw new NotFoundError("Run item");
  if (actor.role === "delivery_rider") {
    assertPermission(actor, PERMISSIONS.riderDelivery);
    if (String(run.rider) !== actor.userId) throw new ForbiddenError("Run is assigned to another rider");
    assertActiveAssignedBranchAccess(actor, branch);
  } else {
    assertPermission(actor, PERMISSIONS.deliveryHandover);
    assertBranchAccess(actor, branch);
  }
  if (String(shipment.activeDeliveryRun) !== runId || !["out_for_delivery", "delivery_attempt_failed", "assigned_for_delivery"].includes(shipment.currentStatus)) throw new ConflictError("Parcel is not active in this run");
  if (!["failed", "out_for_delivery", "handed_over"].includes(item.status)) throw new ConflictError("Run item is not awaiting return");
  const target: ShipmentStatus = disposition === "hold" ? "held_at_branch" : "received_at_destination_branch";
  await transitionShipment({ shipment, actor, toStatus: target, eventType: "delivery.returned_to_branch", session,
    branchId: String(branch._id), branchName: `${branch.name} (${branch.code})`, custodyType: "branch", custodyId: String(branch._id),
    description: disposition === "hold" ? "Undelivered parcel returned and held at branch" : "Undelivered parcel received back at branch", customerMessage: disposition === "hold" ? "Parcel is held at the destination branch" : "Parcel received at the destination branch",
    reason: note, idempotencyKey: `${idempotencyKey}:return:${shipmentId}`, metadata: { deliveryRunId: runId, locationCity: branch.city }, conditions: { activeDeliveryRun: run._id, currentStatus: shipment.currentStatus },
    set: { exceptionState: disposition === "hold" ? "open" : shipment.exceptionState }, unset: { activeDeliveryRun: "" } });
  await DeliveryRunItem.updateOne({ _id: item._id }, { $set: { status: "returned", returnedAt: new Date(), notes: note } }, { session });
  await refreshRunCompletion(runId, session);
  await auditLog(actor, { action: "delivery.item_returned", entityType: "Shipment", entityId: shipmentId, oldValue: { status: shipment.currentStatus, runId }, newValue: { status: target, disposition }, reason: note, branchId: String(branch._id) }, session);
  return { status: target, awbNumber: shipment.awbNumber, runId, disposition };
}

export async function riderReturn(shipmentId: string, input: z.infer<typeof riderReturnSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.riderDelivery);
  if (actor.role !== "delivery_rider") throw new ForbiddenError("This action is restricted to delivery riders");
  await getShipmentForActor(shipmentId, actor);
  const { shipment, branchId } = await shipmentScanContext(shipmentId);
  const runId = shipment.activeDeliveryRun ? String(shipment.activeDeliveryRun) : undefined;
  if (!runId) {
    // Allow an idempotent retry to be returned by the idempotency layer before rejecting a new request.
    return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "return", branchId, payload: input, ...device }, async () => { throw new ConflictError("Shipment has no active delivery run"); });
  }
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "return", branchId, payload: input, ...device }, (session) => returnDeliveryItemInternal(runId, shipmentId, input.disposition, actor, session, input.note || input.reason || "Parcel returned by rider", input.idempotencyKey).then((result) => ({ ...result, message: "Parcel returned and run item reconciled" })));
}

export async function reconcileDeliveryRun(runId: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  return withTransaction(async (session) => {
    const run = await runForUpdate(runId, session);
    const branch = await branchForRun(run, session);
    assertBranchAccess(actor, branch);
    const items = await DeliveryRunItem.find({ run: run._id }).session(session);
    if (!items.length || run.status !== "completed") throw new ConflictError("Run must have items and be completed before reconciliation");
    const pending = items.filter((item) => !["delivered", "returned", "cancelled"].includes(item.status));
    if (pending.length) throw new ConflictError(`${pending.length} parcels still require delivery or physical return to branch`);
    for (const item of items.filter((item) => item.status === "returned")) {
      const shipment = await Shipment.findById(item.shipment).session(session).lean();
      if (!shipment || shipment.activeDeliveryRun || String(shipment.currentBranch) !== String(branch._id)) throw new ConflictError(`${item.awbNumber} has not been physically received back at branch`);
    }
    await DeliveryRun.updateOne({ _id: run._id, status: "completed" }, { $set: { status: "reconciled", completionStatus: "reconciled" }, $inc: { version: 1 } }, { session });
    await auditLog(actor, { action: "delivery_run.reconciled", entityType: "DeliveryRun", entityId: runId, oldValue: { status: run.status }, newValue: { status: "reconciled", items: items.length }, branchId: String(branch._id) }, session);
    return { runNumber: run.runNumber, status: "reconciled", itemCount: items.length };
  });
}

export async function cancelDeliveryRun(runId: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  if (reason.trim().length < 5) throw new ValidationError("Cancellation reason is required");
  return withTransaction(async (session) => {
    const run = await runForUpdate(runId, session);
    const branch = await branchForRun(run, session);
    assertBranchAccess(actor, branch);
    if (!["draft", "assigned"].includes(run.status)) throw new ConflictError("A handed-over or active run cannot be cancelled; reconcile its parcels instead");
    const items = await DeliveryRunItem.find({ run: run._id }).session(session);
    for (const item of items) {
      const shipment = await Shipment.findById(item.shipment).session(session);
      if (!shipment) continue;
      await transitionShipment({ shipment, actor, toStatus: "received_at_destination_branch", eventType: "delivery_run.cancelled", session, branchId: String(branch._id), branchName: branch.name,
        custodyType: "branch", custodyId: String(branch._id), description: "Delivery run cancelled", reason, idempotencyKey: `cancel:${runId}:${shipment._id}`,
        conditions: { activeDeliveryRun: run._id, currentStatus: "assigned_for_delivery" }, unset: { activeDeliveryRun: "" }, metadata: { locationCity: branch.city } });
      item.status = "cancelled"; await item.save({ session });
    }
    await DeliveryRun.updateOne({ _id: run._id }, { $set: { status: "cancelled", cancelledReason: reason }, $inc: { version: 1 } }, { session });
    await auditLog(actor, { action: "delivery_run.cancelled", entityType: "DeliveryRun", entityId: runId, oldValue: { status: run.status }, newValue: { status: "cancelled" }, reason, branchId: String(branch._id) }, session);
    return { runNumber: run.runNumber, status: "cancelled" };
  });
}
