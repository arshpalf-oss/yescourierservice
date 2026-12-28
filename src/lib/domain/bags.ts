import { Branch, Route } from "@/models/core";
import { BagOrContainer, Shipment } from "@/models/operations";
import { ReturnToOriginRecord } from "@/models/delivery";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { bagCreateSchema, bagShipmentSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";
import { getSettings } from "@/lib/domain/settings";
import { idempotentScan, payloadHash, type DeviceContext } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { appendShipmentEvent } from "@/lib/domain/events";
import { scanPresentation } from "@/lib/domain/scan-presenter";
import { canReachFinalVia } from "@/lib/domain/routes";

// DeviceContext is structurally shared with scan operations.
export type { DeviceContext } from "@/lib/domain/idempotency";

async function replayBagCreation(input: z.infer<typeof bagCreateSchema>, actor: ActorContext, requestHash: string) {
  if (!input.idempotencyKey) return null;
  const existing = await BagOrContainer.findOne({ idempotencyKey: input.idempotencyKey }).lean();
  if (!existing) return null;
  if (String(existing.createdBy) !== actor.userId || existing.idempotencyRequestHash !== requestHash) throw new ConflictError("Bag idempotency key replay does not match the original request");
  const origin = await Branch.findById(existing.origin).lean();
  if (!origin) throw new NotFoundError("Bag origin");
  assertBranchAccess(actor, origin);
  return { data: existing, duplicate: true };
}

export async function createBag(input: z.infer<typeof bagCreateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.bagManage);
  const requestHash = payloadHash(input);
  const existing = await replayBagCreation(input, actor, requestHash);
  if (existing) return existing;
  const settings = await getSettings();
  if (input.type === "custom" && (!input.customType || !settings.operations.customBagTypes.includes(input.customType))) {
    throw new ValidationError("Custom grouping type is not configured by an administrator");
  }
  try {
    return await withTransaction(async (session) => {
    const [origin, destination] = await Promise.all([
      Branch.findOne({ _id: input.originBranchId, active: true }).session(session), Branch.findOne({ _id: input.destinationBranchId, active: true }).session(session),
    ]);
    if (!origin || !destination) throw new NotFoundError("Active origin or destination");
    assertBranchAccess(actor, origin);
    if (String(origin._id) === String(destination._id)) throw new ValidationError("Bag origin and destination must differ");
    const route = await Route.findOne({ origin: origin._id, destination: destination._id, active: true }).session(session).lean();
    if (!route) throw new ConflictError("No active route connects this bag's origin and destination");
    const [bag] = await BagOrContainer.create([{
      code: input.code, barcodeData: `YCS-GROUP:${input.code}`, idempotencyKey: input.idempotencyKey, idempotencyRequestHash: input.idempotencyKey ? requestHash : undefined,
      type: input.type, customType: input.customType, status: "open", origin: origin._id, destination: destination._id,
      shipmentIds: [], shipmentCount: 0, createdBy: actor.userId,
    }], { session });
    if (!bag) throw new ConflictError("Bag could not be created");
      await auditLog(actor, { action: "bag.created", entityType: "BagOrContainer", entityId: String(bag._id), newValue: { code: bag.code, type: bag.type, origin: origin.code, destination: destination.code }, branchId: String(origin._id) }, session);
      return { data: bag, duplicate: false };
    });
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      const replay = await replayBagCreation(input, actor, requestHash);
      if (replay) return replay;
    }
    throw error;
  }
}

export async function addShipmentToBag(bagId: string, input: z.infer<typeof bagShipmentSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.bagManage);
  const [bagInitial, shipmentInitial] = await Promise.all([BagOrContainer.findById(bagId).lean(), Shipment.findById(input.shipmentId).lean()]);
  if (!bagInitial) throw new NotFoundError("Bag");
  if (!shipmentInitial) throw new NotFoundError("Shipment");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "bag", entityId: bagId, action: "assign_shipment", branchId: String(bagInitial.origin), payload: input, ...device }, async (session) => {
      const [bag, shipment] = await Promise.all([BagOrContainer.findById(bagId).session(session), Shipment.findById(input.shipmentId).session(session)]);
      if (!bag || !shipment) throw new NotFoundError("Bag or shipment");
      const origin = await Branch.findById(bag.origin).session(session).lean();
      if (!origin) throw new NotFoundError("Origin branch");
      assertBranchAccess(actor, origin);
      if (bag.status !== "open" || bag.activeManifest) throw new ConflictError("Only an open, unmanifested bag can accept parcels");
      if (String(shipment.currentBranch) !== String(bag.origin)) throw new ConflictError("Shipment is not at the bag's origin");
      if (!['sorted', 'return_initiated'].includes(shipment.currentStatus)) throw new ConflictError("Only sorted parcels or authorized return parcels can be bagged");
      const route = await Route.findOne({ origin: bag.origin, destination: bag.destination, active: true }).session(session).lean();
      if (!route) throw new ConflictError("The bag's route is no longer active");
      let finalDestination = String(shipment.destinationBranch);
      if (shipment.returnToOrigin) {
        const returnRecord = await ReturnToOriginRecord.findById(shipment.returnToOrigin).session(session).lean();
        if (!returnRecord) throw new ConflictError("Return record is missing for this return shipment");
        finalDestination = String(returnRecord.toBranch);
      }
      if (!await canReachFinalVia(String(bag.origin), String(bag.destination), finalDestination, session)) {
        throw new ConflictError("The proposed bag leg has no active route path to the shipment's final destination");
      }
      const updatedBag = await BagOrContainer.findOneAndUpdate(
        { _id: bag._id, status: "open", activeManifest: null, version: bag.version },
        { $addToSet: { shipmentIds: shipment._id }, $inc: { shipmentCount: 1, version: 1 } }, { new: true, session },
      );
      if (!updatedBag) throw new ConflictError("Bag changed concurrently; reload and retry");
      const updated = await transitionShipment({
        shipment, actor, toStatus: "bagged", eventType: "bag.assigned", session, branchId: String(bag.origin), branchName: origin.name,
        custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id),
        description: `Parcel assigned to ${bag.type} ${bag.code}`, publicSafe: true, customerMessage: "Parcel packed for the next transit leg",
        idempotencyKey: input.idempotencyKey, metadata: { bagId: String(bag._id), bagCode: bag.code, locationCity: origin.city },
        conditions: { currentBranch: bag.origin, activeBagOrContainer: null, activeManifest: null, activeDeliveryRun: null, currentStatus: { $in: ["sorted", "return_initiated"] } },
        set: { activeBagOrContainer: bag._id },
      });
      if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin, status: { $in: ["initiated", "in_transit"] } }, { $set: { status: "bagged" }, $push: { history: { status: "bagged", at: new Date(), actorId: actor.userId } } }, { session });
      await auditLog(actor, { action: "bag.shipment_assigned", entityType: "BagOrContainer", entityId: bagId, oldValue: { shipmentCount: bag.shipmentCount }, newValue: { shipmentCount: updatedBag.shipmentCount, awb: shipment.awbNumber }, branchId: String(bag.origin) }, session);
      return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), bagCode: bag.code, shipmentCount: updatedBag.shipmentCount, message: `${shipment.awbNumber} added to ${bag.code}` };
  });
}

export async function removeShipmentFromBag(bagId: string, shipmentId: string, input: { idempotencyKey: string; reason?: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.bagManage);
  const bagInitial = await BagOrContainer.findById(bagId).lean();
  if (!bagInitial) throw new NotFoundError("Bag");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "bag", entityId: bagId, action: "remove_shipment", branchId: String(bagInitial.origin), payload: { ...input, shipmentId }, ...device }, async (session) => {
    const [bag, shipment] = await Promise.all([BagOrContainer.findById(bagId).session(session), Shipment.findById(shipmentId).session(session)]);
    if (!bag || !shipment) throw new NotFoundError("Bag or shipment");
    const origin = await Branch.findById(bag.origin).session(session).lean();
    if (!origin) throw new NotFoundError("Origin branch");
    assertBranchAccess(actor, origin);
    if (bag.status !== "open") throw new ConflictError("Sealed bags require an authorized manifest exception workflow");
    const isReturn = Boolean(shipment.returnToOrigin);
    const updated = await transitionShipment({
      shipment, actor, toStatus: isReturn ? "return_initiated" : "sorted", eventType: "bag.shipment_removed", session,
      branchId: String(bag.origin), branchName: origin.name, custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id),
      description: `Parcel removed from ${bag.code}`, reason: input.reason, idempotencyKey: input.idempotencyKey,
      conditions: { activeBagOrContainer: bag._id, currentStatus: "bagged" }, unset: { activeBagOrContainer: "" },
      metadata: { bagId, locationCity: origin.city },
    });
    const updatedBag = await BagOrContainer.findOneAndUpdate({ _id: bag._id, status: "open", version: bag.version, shipmentCount: { $gt: 0 } }, { $pull: { shipmentIds: shipment._id }, $inc: { shipmentCount: -1, version: 1 } }, { new: true, session });
    if (!updatedBag) throw new ConflictError("Bag changed concurrently; reload and retry");
    if (isReturn && shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "initiated" } }, { session });
    await auditLog(actor, { action: "bag.shipment_removed", entityType: "BagOrContainer", entityId: bagId, newValue: { awb: shipment.awbNumber, shipmentCount: updatedBag.shipmentCount }, reason: input.reason, branchId: String(bag.origin) }, session);
    return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), bagCode: bag.code, shipmentCount: updatedBag.shipmentCount, message: `${shipment.awbNumber} removed from ${bag.code}` };
  });
}

export async function sealBag(bagId: string, input: { idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.bagManage);
  const initial = await BagOrContainer.findById(bagId).lean();
  if (!initial) throw new NotFoundError("Bag");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "bag", entityId: bagId, action: "seal", branchId: String(initial.origin), payload: input, ...device }, async (session) => {
    const bag = await BagOrContainer.findById(bagId).session(session);
    if (!bag) throw new NotFoundError("Bag");
    const origin = await Branch.findById(bag.origin).session(session).lean();
    if (!origin) throw new NotFoundError("Origin branch");
    assertBranchAccess(actor, origin);
    if (bag.status !== "open") throw new ConflictError(`Bag is already ${bag.status}`);
    if (bag.shipmentCount < 1 || bag.shipmentCount !== bag.shipmentIds.length) throw new ConflictError("Bag count does not reconcile; correct the contents before sealing");
    const shipments = await Shipment.find({ _id: { $in: bag.shipmentIds }, activeBagOrContainer: bag._id, currentStatus: "bagged" }).session(session);
    if (shipments.length !== bag.shipmentCount) throw new ConflictError("One or more parcels no longer belong to this bag");
    const sealed = await BagOrContainer.findOneAndUpdate({ _id: bag._id, status: "open", version: bag.version }, { $set: { status: "sealed", sealedAt: new Date() }, $inc: { version: 1 } }, { new: true, session });
    if (!sealed) throw new ConflictError("Bag changed concurrently");
    for (const shipment of shipments) {
      await appendShipmentEvent({ shipment, actor, eventType: "bag.sealed", toStatus: "bagged", fromStatus: "bagged", locationId: String(origin._id), locationCity: origin.city, description: `Bag ${bag.code} sealed at ${origin.name}`, publicSafe: false, idempotencyKey: `${input.idempotencyKey}:bag:${shipment._id}` }, session);
    }
    await auditLog(actor, { action: "bag.sealed", entityType: "BagOrContainer", entityId: bagId, oldValue: { status: "open" }, newValue: { status: "sealed", shipmentCount: bag.shipmentCount }, branchId: String(origin._id) }, session);
    return { bagCode: bag.code, status: "sealed", shipmentCount: bag.shipmentCount, nextValidActions: ["assign_manifest"], message: `${bag.code} sealed with ${bag.shipmentCount} parcels` };
  });
}
