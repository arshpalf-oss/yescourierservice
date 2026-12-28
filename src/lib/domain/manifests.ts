import type { ClientSession } from "mongoose";
import { Branch, Route, Vehicle } from "@/models/core";
import { BagOrContainer, Manifest, ManifestItem, Shipment, type IShipment } from "@/models/operations";
import { ReturnToOriginRecord } from "@/models/delivery";
import { ExceptionCase } from "@/models/admin";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { manifestCreateSchema, manifestReceiveSchema, manifestShipmentSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog, notify } from "@/lib/security/audit";
import { getSettings } from "@/lib/domain/settings";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { idempotentScan, payloadHash, type DeviceContext } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { createException } from "@/lib/domain/exceptions";
import { canReachFinalVia } from "@/lib/domain/routes";

async function location(id: unknown, session?: ClientSession) {
  const query = Branch.findOne({ _id: id, active: true });
  if (session) query.session(session);
  const branch = await query.lean();
  if (!branch) throw new NotFoundError("Active location");
  return branch;
}

async function manifestForUpdate(id: string, session: ClientSession) {
  const manifest = await Manifest.findById(id).session(session);
  if (!manifest) throw new NotFoundError("Manifest");
  return manifest;
}

async function addStatusHistory(manifestId: string, status: string, actor: ActorContext, session: ClientSession, reason?: string) {
  await Manifest.updateOne({ _id: manifestId }, { $push: { statusHistory: { status, at: new Date(), actorId: actor.userId, actorName: actor.name, reason } } }, { session });
}

async function replayManifestCreation(input: z.infer<typeof manifestCreateSchema>, actor: ActorContext, requestHash: string) {
  if (!input.idempotencyKey) return null;
  const existing = await Manifest.findOne({ idempotencyKey: input.idempotencyKey }).lean();
  if (!existing) return null;
  if (String(existing.createdBy) !== actor.userId || existing.idempotencyRequestHash !== requestHash) throw new ConflictError("Manifest idempotency key replay does not match the original request");
  const origin = await Branch.findById(existing.origin).lean();
  if (!origin) throw new NotFoundError("Manifest origin");
  assertBranchAccess(actor, origin);
  return { data: existing, duplicate: true };
}

export async function createManifest(input: z.infer<typeof manifestCreateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const requestHash = payloadHash(input);
  const existing = await replayManifestCreation(input, actor, requestHash);
  if (existing) return existing;
  const settings = await getSettings();
  try {
    return await withTransaction(async (session) => {
    const [origin, destination, route] = await Promise.all([
      Branch.findOne({ _id: input.originBranchId, active: true }).session(session),
      Branch.findOne({ _id: input.destinationBranchId, active: true }).session(session),
      Route.findOne({ _id: input.routeId, origin: input.originBranchId, destination: input.destinationBranchId, active: true }).session(session),
    ]);
    if (!origin || !destination) throw new NotFoundError("Active origin or destination");
    if (!route) throw new ConflictError("Select an active route matching the manifest origin and destination");
    assertBranchAccess(actor, origin);
    const vehicleId = input.vehicleId ?? (route.vehicle ? String(route.vehicle) : undefined);
    if (vehicleId) {
      const vehicle = await Vehicle.findOne({ _id: vehicleId, branch: origin._id, active: true, archivedAt: { $exists: false } }).session(session).lean();
      if (!vehicle) throw new ConflictError("Select an active vehicle assigned to the manifest origin, or update the route's default vehicle");
    }
    const manifestNumber = await nextFormattedNumber(settings.operations.manifestPrefix, "manifest", session);
    const [manifest] = await Manifest.create([{
      manifestNumber, idempotencyKey: input.idempotencyKey, idempotencyRequestHash: input.idempotencyKey ? requestHash : undefined, origin: origin._id, destination: destination._id, route: route._id,
      vehicle: vehicleId, driverSnapshot: input.driverName ? { name: input.driverName, phone: input.driverPhone ?? "" } : undefined,
      createdBy: actor.userId, status: "draft", bagIds: [], expectedParcelCount: 0, actualScannedParcelCount: 0,
      preDispatchReconciled: false, discrepancies: [], statusHistory: [{ status: "draft", at: new Date(), actorId: actor.userId, actorName: actor.name }],
    }], { session });
    if (!manifest) throw new ConflictError("Manifest could not be created");
    await auditLog(actor, { action: "manifest.created", entityType: "Manifest", entityId: String(manifest._id), newValue: { manifestNumber, origin: origin.code, destination: destination.code, route: route.code }, branchId: String(origin._id) }, session);
      await notify({ branchId: String(destination._id), type: "manifest.created", title: `Draft manifest ${manifestNumber}`, body: `A draft manifest from ${origin.name} is being prepared for ${destination.name}.`, entityType: "Manifest", entityId: String(manifest._id) }, session);
      return { data: manifest, duplicate: false };
    });
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      const replay = await replayManifestCreation(input, actor, requestHash);
      if (replay) return replay;
    }
    throw error;
  }
}

export async function addBagToManifest(manifestId: string, bagId: string, idempotencyKey: string, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const [manifestInitial, bagInitial] = await Promise.all([Manifest.findById(manifestId).lean(), BagOrContainer.findById(bagId).lean()]);
  if (!manifestInitial) throw new NotFoundError("Manifest");
  if (!bagInitial) throw new NotFoundError("Bag");
  return idempotentScan({ actor, idempotencyKey, entityType: "manifest", entityId: manifestId, action: "assign_bag", branchId: String(manifestInitial.origin), payload: { bagId, idempotencyKey }, ...device }, async (session) => {
    const [manifest, bag] = await Promise.all([manifestForUpdate(manifestId, session), BagOrContainer.findById(bagId).session(session)]);
    if (!bag) throw new NotFoundError("Bag");
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "draft") throw new ConflictError("Parcels can only be added to a draft manifest");
    if (bag.status !== "sealed" || bag.activeManifest) throw new ConflictError("Only a sealed bag with no active manifest can be assigned");
    if (String(bag.origin) !== String(manifest.origin) || String(bag.destination) !== String(manifest.destination)) throw new ConflictError("Bag and manifest routes do not match");
    const shipments = await Shipment.find({ _id: { $in: bag.shipmentIds }, activeBagOrContainer: bag._id, currentStatus: "bagged" }).session(session);
    if (shipments.length !== bag.shipmentCount || bag.shipmentCount < 1) throw new ConflictError("Bag contents do not reconcile");
    for (const shipment of shipments) {
      const returnRecord = shipment.returnToOrigin ? await ReturnToOriginRecord.findById(shipment.returnToOrigin).session(session).lean() : null;
      const finalDestination = returnRecord ? String(returnRecord.toBranch) : String(shipment.destinationBranch);
      if (!await canReachFinalVia(String(manifest.origin), String(manifest.destination), finalDestination, session)) throw new ConflictError(`${shipment.awbNumber} has no active onward route through this manifest`);
    }
    const updatedManifest = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "draft", version: manifest.version }, { $addToSet: { bagIds: bag._id }, $inc: { expectedParcelCount: bag.shipmentCount, version: 1 } }, { new: true, session });
    if (!updatedManifest) throw new ConflictError("Manifest changed concurrently");
    const updatedBag = await BagOrContainer.findOneAndUpdate({ _id: bag._id, status: "sealed", activeManifest: null, version: bag.version }, { $set: { activeManifest: manifest._id }, $inc: { version: 1 } }, { new: true, session });
    if (!updatedBag) throw new ConflictError("Bag changed concurrently");
    for (const shipment of shipments) {
      await transitionShipment({
        shipment, actor, toStatus: "manifested", eventType: "manifest.bag_assigned", session, branchId: String(origin._id), branchName: origin.name,
        custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id),
        description: `Bag ${bag.code} assigned to manifest ${manifest.manifestNumber}`, customerMessage: "Parcel prepared for outgoing transit",
        idempotencyKey: `${idempotencyKey}:bag:${bagId}:shipment:${shipment._id}`, metadata: { manifestId, bagId, locationCity: origin.city },
        conditions: { activeBagOrContainer: bag._id, activeManifest: null, currentStatus: "bagged" }, set: { activeManifest: manifest._id },
      });
      if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "manifested", manifest: manifest._id } }, { session });
    }
    await ManifestItem.create([
      { manifest: manifest._id, bag: bag._id, expected: true, received: false, status: "assigned" },
      ...shipments.map((shipment) => ({ manifest: manifest._id, shipment: shipment._id, awbNumber: shipment.awbNumber, expected: true, received: false, status: "assigned" })),
    ], { session });
    await auditLog(actor, { action: "manifest.bag_assigned", entityType: "Manifest", entityId: manifestId, newValue: { bagCode: bag.code, parcelCount: bag.shipmentCount, expectedParcelCount: updatedManifest.expectedParcelCount }, branchId: String(origin._id) }, session);
    return { manifestNumber: manifest.manifestNumber, bagCode: bag.code, addedParcels: bag.shipmentCount, expectedParcelCount: updatedManifest.expectedParcelCount, status: "draft", nextValidActions: ["add_bag", "add_loose_shipment", "seal"] };
  });
}

export async function addLooseShipmentToManifest(manifestId: string, input: z.infer<typeof manifestShipmentSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const [manifestInitial, shipmentInitial] = await Promise.all([Manifest.findById(manifestId).lean(), Shipment.findById(input.shipmentId).lean()]);
  if (!manifestInitial) throw new NotFoundError("Manifest");
  if (!shipmentInitial) throw new NotFoundError("Shipment");
  const settings = await getSettings();
  if (!settings.operations.allowLooseDispatch || !input.looseOverrideReason) throw new ForbiddenError("Loose dispatch is disabled or requires an authorized reason");
  assertPermission(actor, PERMISSIONS.manifestLoose);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "manifest", entityId: manifestId, action: "assign_loose_shipment", branchId: String(manifestInitial.origin), payload: input, ...device }, async (session) => {
    const [manifest, shipment] = await Promise.all([manifestForUpdate(manifestId, session), Shipment.findById(input.shipmentId).session(session)]);
    if (!shipment) throw new NotFoundError("Shipment");
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "draft") throw new ConflictError("Only a draft manifest accepts loose parcels");
    if (!["sorted", "return_initiated"].includes(shipment.currentStatus)) throw new ConflictError("Only sorted or return-initiated loose parcels can be assigned");
    if (String(shipment.currentBranch) !== String(manifest.origin)) throw new ConflictError("Shipment is not at the manifest origin");
    const returnRecord = shipment.returnToOrigin ? await ReturnToOriginRecord.findById(shipment.returnToOrigin).session(session).lean() : null;
    if (shipment.returnToOrigin && !returnRecord) throw new ConflictError("Return record is missing for this shipment");
    const finalDestination = returnRecord ? String(returnRecord.toBranch) : String(shipment.destinationBranch);
    if (!await canReachFinalVia(String(manifest.origin), String(manifest.destination), finalDestination, session)) throw new ConflictError("Manifest leg has no active route path to the final destination");
    const updatedManifest = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "draft", version: manifest.version }, { $inc: { expectedParcelCount: 1, version: 1 } }, { new: true, session });
    if (!updatedManifest) throw new ConflictError("Manifest changed concurrently");
    const updated = await transitionShipment({
      shipment, actor, toStatus: "manifested", eventType: "manifest.loose_assigned", session, branchId: String(origin._id), branchName: origin.name,
      custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id), description: `Loose parcel assigned to ${manifest.manifestNumber}`,
      reason: input.looseOverrideReason, idempotencyKey: input.idempotencyKey, metadata: { manifestId, loose: true, locationCity: origin.city },
      conditions: { currentBranch: manifest.origin, activeBagOrContainer: null, activeManifest: null, activeDeliveryRun: null, currentStatus: { $in: ["sorted", "return_initiated"] } }, set: { activeManifest: manifest._id },
    });
    await ManifestItem.create([{ manifest: manifest._id, shipment: shipment._id, awbNumber: shipment.awbNumber, expected: true, received: false, status: "assigned" }], { session });
    if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "manifested", manifest: manifest._id } }, { session });
    await auditLog(actor, { action: "manifest.loose_assigned", entityType: "Manifest", entityId: manifestId, newValue: { awb: shipment.awbNumber, status: updated.currentStatus }, reason: input.looseOverrideReason, branchId: String(origin._id) }, session);
    return { manifestNumber: manifest.manifestNumber, awbNumber: shipment.awbNumber, expectedParcelCount: updatedManifest.expectedParcelCount, status: "draft", nextValidActions: ["add_bag", "add_loose_shipment", "seal"] };
  });
}

export async function removeShipmentFromManifest(manifestId: string, shipmentId: string, idempotencyKey: string, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey, entityType: "manifest", entityId: manifestId, action: "remove_shipment", branchId: String(initial.origin), payload: { shipmentId, idempotencyKey }, ...device }, async (session) => {
    const [manifest, shipment] = await Promise.all([manifestForUpdate(manifestId, session), Shipment.findById(shipmentId).session(session)]);
    if (!shipment) throw new NotFoundError("Shipment");
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "draft") throw new ConflictError("Only draft manifest assignments can be removed");
    if (shipment.activeBagOrContainer) throw new ConflictError("This parcel belongs to a bag; remove the whole bag instead");
    const updated = await transitionShipment({
      shipment, actor, toStatus: shipment.returnToOrigin ? "return_initiated" : "sorted", eventType: "manifest.shipment_removed", session,
      branchId: String(origin._id), branchName: origin.name, custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id),
      description: `Loose parcel removed from ${manifest.manifestNumber}`, idempotencyKey,
      conditions: { activeManifest: manifest._id, activeBagOrContainer: null, currentStatus: "manifested" }, unset: { activeManifest: "" }, metadata: { locationCity: origin.city },
    });
    await ManifestItem.deleteOne({ manifest: manifest._id, shipment: shipment._id }, { session });
    await Manifest.updateOne({ _id: manifest._id, status: "draft", expectedParcelCount: { $gt: 0 } }, { $inc: { expectedParcelCount: -1, version: 1 } }, { session });
    if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "initiated" }, $unset: { manifest: "" } }, { session });
    await auditLog(actor, { action: "manifest.shipment_removed", entityType: "Manifest", entityId: manifestId, newValue: { awb: shipment.awbNumber, status: updated.currentStatus }, branchId: String(origin._id) }, session);
    return { awbNumber: shipment.awbNumber, status: updated.currentStatus, message: "Parcel removed from draft manifest" };
  });
}

export async function removeBagFromManifest(manifestId: string, bagId: string, idempotencyKey: string, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey, entityType: "manifest", entityId: manifestId, action: "remove_bag", branchId: String(initial.origin), payload: { bagId, idempotencyKey }, ...device }, async (session) => {
    const [manifest, bag] = await Promise.all([manifestForUpdate(manifestId, session), BagOrContainer.findById(bagId).session(session)]);
    if (!bag) throw new NotFoundError("Bag");
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "draft" || String(bag.activeManifest) !== manifestId) throw new ConflictError("Bag is not assigned to this draft manifest");
    const shipments = await Shipment.find({ activeManifest: manifest._id, activeBagOrContainer: bag._id, currentStatus: "manifested" }).session(session);
    if (shipments.length !== bag.shipmentCount) throw new ConflictError("Bag and manifest contents do not reconcile");
    for (const shipment of shipments) {
      await transitionShipment({ shipment, actor, toStatus: "bagged", eventType: "manifest.bag_removed", session, branchId: String(origin._id), branchName: origin.name,
        custodyType: origin.locationType === "hub" ? "hub" : "branch", custodyId: String(origin._id), description: `Bag ${bag.code} removed from ${manifest.manifestNumber}`,
        idempotencyKey: `${idempotencyKey}:${shipment._id}`, conditions: { activeManifest: manifest._id, activeBagOrContainer: bag._id }, unset: { activeManifest: "" }, metadata: { locationCity: origin.city } });
      if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "bagged" }, $unset: { manifest: "" } }, { session });
    }
    await BagOrContainer.updateOne({ _id: bag._id, activeManifest: manifest._id }, { $unset: { activeManifest: "" }, $inc: { version: 1 } }, { session });
    await ManifestItem.deleteMany({ manifest: manifest._id, $or: [{ bag: bag._id }, { shipment: { $in: shipments.map((shipment) => shipment._id) } }] }, { session });
    await Manifest.updateOne({ _id: manifest._id, status: "draft" }, { $pull: { bagIds: bag._id }, $inc: { expectedParcelCount: -bag.shipmentCount, version: 1 } }, { session });
    await auditLog(actor, { action: "manifest.bag_removed", entityType: "Manifest", entityId: manifestId, newValue: { bagCode: bag.code }, branchId: String(origin._id) }, session);
    return { bagCode: bag.code, removedParcels: bag.shipmentCount, message: "Bag returned to sealed, unmanifested state" };
  });
}

export async function sealManifest(manifestId: string, input: { expectedParcelCount: number; overrideReason?: string; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestManage);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "manifest", entityId: manifestId, action: "seal", branchId: String(initial.origin), payload: input, ...device }, async (session) => {
    const manifest = await manifestForUpdate(manifestId, session);
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "draft") throw new ConflictError("Only a draft manifest can be sealed");
    const assigned = await Shipment.countDocuments({ activeManifest: manifest._id, currentStatus: "manifested" }).session(session);
    if (assigned !== manifest.expectedParcelCount || assigned < 1) throw new ConflictError(`Manifest count mismatch: ${assigned} assigned parcels versus ${manifest.expectedParcelCount} expected`);
    const matches = input.expectedParcelCount === assigned;
    if (!matches && !input.overrideReason) throw new ConflictError("Verified count differs from scanned count; a manager-approved exception reason is required");
    if (!matches) assertPermission(actor, PERMISSIONS.manifestOverride);
    const sealed = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "draft", version: manifest.version }, {
      $set: { status: "sealed", actualScannedParcelCount: input.expectedParcelCount, preDispatchReconciled: matches, dispatchOverrideReason: matches ? undefined : input.overrideReason },
      $inc: { version: 1 },
    }, { new: true, session });
    if (!sealed) throw new ConflictError("Manifest changed concurrently");
    await addStatusHistory(manifestId, "sealed", actor, session, input.overrideReason);
    if (!matches) await createException({ type: "manifest_count_mismatch", severity: "high", notes: `Verified ${input.expectedParcelCount} parcels against ${assigned} scanned assignments`, branchId: String(origin._id), manifestId }, actor, session);
    await auditLog(actor, { action: "manifest.sealed", entityType: "Manifest", entityId: manifestId, oldValue: { status: "draft", expected: manifest.expectedParcelCount }, newValue: { status: "sealed", verified: input.expectedParcelCount, reconciled: matches }, reason: input.overrideReason, branchId: String(origin._id) }, session);
    return { manifestNumber: manifest.manifestNumber, status: "sealed", expectedParcelCount: assigned, verifiedParcelCount: input.expectedParcelCount, preDispatchReconciled: matches, nextValidActions: matches ? ["dispatch"] : ["dispatch_with_override"] };
  });
}

export async function dispatchManifest(manifestId: string, input: { overrideReason?: string; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestDispatch);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "manifest", entityId: manifestId, action: "dispatch", branchId: String(initial.origin), payload: input, ...device }, async (session) => {
    const manifest = await manifestForUpdate(manifestId, session);
    const origin = await location(manifest.origin, session);
    assertBranchAccess(actor, origin);
    if (manifest.status !== "sealed") throw new ConflictError("Only a sealed manifest can be dispatched");
    if (!manifest.preDispatchReconciled) {
      if (!input.overrideReason) throw new ConflictError("Dispatch requires reconciliation or a manager-approved exception reason");
      assertPermission(actor, PERMISSIONS.manifestOverride);
    }
    const route = await Route.findOne({ _id: manifest.route, active: true }).session(session).lean();
    if (!route) throw new ConflictError("Manifest route is no longer active");
    const shipments = await Shipment.find({ activeManifest: manifest._id, currentStatus: "manifested" }).session(session);
    if (shipments.length !== manifest.expectedParcelCount) throw new ConflictError("Assigned parcel count changed before dispatch");
    const dispatched = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "sealed", version: manifest.version }, { $set: { status: "dispatched", dispatchTime: new Date(), dispatchOverrideReason: input.overrideReason ?? manifest.dispatchOverrideReason }, $inc: { version: 1 } }, { new: true, session });
    if (!dispatched) throw new ConflictError("Manifest changed concurrently");
    await BagOrContainer.updateMany({ _id: { $in: manifest.bagIds }, activeManifest: manifest._id, status: "sealed" }, { $set: { status: "dispatched", dispatchedAt: new Date() }, $inc: { version: 1 } }, { session });
    for (const shipment of shipments) {
      const isReturn = Boolean(shipment.returnToOrigin);
      await transitionShipment({
        shipment, actor, toStatus: isReturn ? "return_in_transit" : "dispatched", eventType: "manifest.dispatched", session,
        branchId: String(origin._id), branchName: manifest.manifestNumber, custodyType: "in_transit", custodyId: manifestId,
        description: `Manifest ${manifest.manifestNumber} dispatched from ${origin.name}`, customerMessage: isReturn ? "Return shipment is in transit" : "Parcel dispatched and in transit",
        idempotencyKey: `${input.idempotencyKey}:dispatch:${shipment._id}`, metadata: { manifestId, locationCity: origin.city },
        conditions: { activeManifest: manifest._id, currentStatus: "manifested" },
      });
      if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $set: { status: "in_transit", manifest: manifest._id }, $push: { history: { status: "in_transit", at: new Date(), actorId: actor.userId } } }, { session });
    }
    await ManifestItem.updateMany({ manifest: manifest._id, expected: true, status: "assigned" }, { $set: { status: "dispatched" } }, { session });
    await addStatusHistory(manifestId, "dispatched", actor, session, input.overrideReason);
    await auditLog(actor, { action: "manifest.dispatched", entityType: "Manifest", entityId: manifestId, oldValue: { status: "sealed" }, newValue: { status: "dispatched", parcelCount: shipments.length }, reason: input.overrideReason, branchId: String(origin._id) }, session);
    await notify({ branchId: String(manifest.destination), type: "manifest.incoming", title: `Incoming manifest ${manifest.manifestNumber}`, body: `${shipments.length} parcels dispatched from ${origin.name}.`, entityType: "Manifest", entityId: manifestId }, session);
    return { manifestNumber: manifest.manifestNumber, status: "dispatched", parcelCount: shipments.length, dispatchTime: dispatched.dispatchTime, nextValidActions: ["receive_at_destination"] };
  });
}

export async function receiveManifest(manifestId: string, input: z.infer<typeof manifestReceiveSchema>, actor: ActorContext, device: DeviceContext = {}, externalSession?: ClientSession) {
  assertPermission(actor, PERMISSIONS.manifestReceive);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "manifest", entityId: manifestId, action: "receive", branchId: String(initial.destination), payload: input, ...device }, async (session) => {
    const manifest = await manifestForUpdate(manifestId, session);
    const destination = await location(manifest.destination, session);
    assertBranchAccess(actor, destination);
    if (manifest.status !== "dispatched") throw new ConflictError("Only a dispatched manifest can be received");
    const expectedShipments = await Shipment.find({ activeManifest: manifest._id }).session(session);
    if (expectedShipments.length !== manifest.expectedParcelCount || expectedShipments.some((shipment) => !["dispatched", "return_in_transit"].includes(shipment.currentStatus))) {
      throw new ConflictError("Assigned parcels changed while the manifest was in transit; reconcile the custody discrepancy before receipt");
    }
    const expectedAwbs = new Set(expectedShipments.map((shipment) => shipment.awbNumber));
    const receivedList = input.receivedAwbs.map((awb) => awb.trim().toUpperCase());
    const received = new Set(receivedList);
    const damaged = new Set(input.damagedAwbs.map((awb) => awb.trim().toUpperCase()));
    for (const awb of damaged) if (!received.has(awb) || !expectedAwbs.has(awb)) throw new ValidationError(`Damaged AWB ${awb} must also be an expected, received parcel`);
    const duplicateAwbs = receivedList.filter((awb, index) => receivedList.indexOf(awb) !== index);
    const missing = [...expectedAwbs].filter((awb) => !received.has(awb));
    const extra = [...received].filter((awb) => !expectedAwbs.has(awb));
    const discrepancies: Record<string, unknown>[] = [];
    const discrepancy = (type: string, awbNumber: string, severity: "low" | "medium" | "high" | "critical", notes: string, shipment?: IShipment & { _id: unknown }) => {
      discrepancies.push({ type, awbNumber, notes, resolved: false, createdAt: new Date() });
      return createException({ type, severity, notes, branchId: String(destination._id), manifestId, shipmentId: shipment ? String(shipment._id) : undefined, awbNumber }, actor, session);
    };
    for (const awb of new Set(duplicateAwbs)) await discrepancy("duplicate_scan", awb, "low", "AWB appeared more than once in the receipt scan batch", expectedShipments.find((item) => item.awbNumber === awb));
    for (const awb of missing) {
      const shipment = expectedShipments.find((item) => item.awbNumber === awb);
      await discrepancy("parcel_missing_from_manifest", awb, "high", "Expected parcel was not scanned at manifest receipt", shipment);
      await ManifestItem.updateOne({ manifest: manifest._id, awbNumber: awb }, { $set: { status: "missing", received: false, exceptionType: "parcel_missing_from_manifest" } }, { session });
      if (shipment) {
        await ManifestItem.updateOne({ manifest: manifest._id, shipment: shipment._id }, { $set: { status: "missing", received: false, exceptionType: "parcel_missing_from_manifest" } }, { session });
        // Do not fabricate physical receipt at the destination. Keep the last known
        // branch, move custody to an in-transit investigation, and release active
        // container links so a received/closed bag cannot trap the shipment.
        await transitionShipment({
          shipment, actor, toStatus: "lost_or_damaged_investigation", eventType: "manifest.missing_at_receipt", session,
          branchName: `Manifest ${manifest.manifestNumber} missing-parcel investigation`, custodyType: "in_transit", custodyId: manifestId,
          description: `Expected in manifest ${manifest.manifestNumber} but not scanned at ${destination.name}; investigation opened`,
          customerMessage: "Parcel is missing from the expected delivery manifest and is under investigation",
          idempotencyKey: `${input.idempotencyKey}:missing:${shipment._id}`,
          metadata: { manifestId, locationCity: destination.city, reportedAtBranch: String(destination._id) },
          conditions: { activeManifest: manifest._id, currentStatus: shipment.currentStatus },
          set: { exceptionState: "investigation" }, unset: { activeManifest: "", activeBagOrContainer: "" },
        });
        if (shipment.returnToOrigin) await ReturnToOriginRecord.updateOne({ _id: shipment.returnToOrigin }, { $push: { history: { status: "missing_reported", at: new Date(), actorId: actor.userId, manifestId } }, $unset: { manifest: "" } }, { session });
      }
    }
    for (const awb of extra) {
      const shipment = await Shipment.findOne({ awbNumber: awb }).session(session);
      await discrepancy(shipment ? "extra_parcel_received" : "unknown_awb", awb, "high", shipment ? "Unexpected AWB scanned against this manifest" : "Unknown AWB scanned at manifest receipt", shipment ?? undefined);
      await ManifestItem.create([{ manifest: manifest._id, shipment: shipment?._id, awbNumber: awb, expected: false, received: true, status: "extra", scannedAt: new Date(), exceptionType: "extra_parcel" }], { session });
    }
    let receivedCount = 0;
    for (const shipment of expectedShipments) {
      if (!received.has(shipment.awbNumber)) continue;
      const returnRecord = shipment.returnToOrigin ? await ReturnToOriginRecord.findById(shipment.returnToOrigin).session(session) : null;
      const isReturnOrigin = returnRecord && String(returnRecord.toBranch) === String(destination._id);
      const target: ShipmentStatus = isReturnOrigin ? "received_at_origin_branch" : String(shipment.destinationBranch) === String(destination._id) && !returnRecord ? "received_at_destination_branch" : "received_at_transit_hub";
      await transitionShipment({
        shipment, actor, toStatus: target, eventType: damaged.has(shipment.awbNumber) ? "manifest.received_damaged" : "manifest.received", session,
        branchId: String(destination._id), branchName: `${destination.name} (${destination.code})`, custodyType: destination.locationType === "hub" ? "hub" : "branch", custodyId: String(destination._id),
        description: `Manifest ${manifest.manifestNumber} received at ${destination.name}${damaged.has(shipment.awbNumber) ? "; damage reported" : ""}`,
        customerMessage: damaged.has(shipment.awbNumber) ? "Parcel received; delivery support will review a reported damage concern" : undefined,
        idempotencyKey: `${input.idempotencyKey}:receipt:${shipment._id}`, metadata: { manifestId, locationCity: destination.city, damaged: damaged.has(shipment.awbNumber) },
        conditions: { activeManifest: manifest._id, currentStatus: shipment.currentStatus }, unset: { activeManifest: "", activeBagOrContainer: "" },
        set: damaged.has(shipment.awbNumber) ? { exceptionState: "investigation" } : undefined,
      });
      if (damaged.has(shipment.awbNumber)) await discrepancy("damaged_parcel", shipment.awbNumber, "high", input.notes || "Damage reported during manifest receipt", shipment);
      if (returnRecord) {
        const returnStatus = isReturnOrigin ? "received_origin" : "in_transit";
        returnRecord.status = returnStatus;
        returnRecord.history.push({ status: returnStatus, at: new Date(), actorId: actor.userId, manifestId });
        await returnRecord.save({ session });
      }
      await ManifestItem.updateOne({ manifest: manifest._id, shipment: shipment._id }, { $set: { status: damaged.has(shipment.awbNumber) ? "damaged" : "received", received: true, scannedAt: new Date(), exceptionType: damaged.has(shipment.awbNumber) ? "damaged_parcel" : undefined } }, { session });
      receivedCount += 1;
    }
    const updated = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "dispatched", version: manifest.version }, {
      $set: { status: "received", receiptTime: new Date(), actualScannedParcelCount: received.size }, $push: { discrepancies: { $each: discrepancies } }, $inc: { version: 1 },
    }, { new: true, session });
    if (!updated) throw new ConflictError("Manifest changed concurrently during receipt");
    await BagOrContainer.updateMany({ activeManifest: manifest._id }, { $set: { status: "received", receivedAt: new Date() }, $inc: { version: 1 } }, { session });
    await ManifestItem.updateMany({ manifest: manifest._id, bag: { $exists: true } }, { $set: { status: "received", received: true, scannedAt: new Date() } }, { session });
    await addStatusHistory(manifestId, "received", actor, session, input.notes);
    await auditLog(actor, { action: "manifest.received", entityType: "Manifest", entityId: manifestId, oldValue: { status: "dispatched", expected: expectedAwbs.size }, newValue: { status: "received", received: receivedCount, missing, extra, damaged: [...damaged] }, reason: input.notes, branchId: String(destination._id) }, session);
    return { manifestNumber: manifest.manifestNumber, status: "received", expected: expectedAwbs.size, received: receivedCount, missing, extra, damaged: [...damaged], discrepancyCount: discrepancies.length, nextValidActions: ["reconcile"] };
  }, externalSession ? { session: externalSession } : {});
}

export async function reconcileManifest(manifestId: string, input: { overrideReason?: string; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.manifestReconcile);
  const initial = await Manifest.findById(manifestId).lean();
  if (!initial) throw new NotFoundError("Manifest");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "manifest", entityId: manifestId, action: "reconcile", branchId: String(initial.destination), payload: input, ...device }, async (session) => {
    const manifest = await manifestForUpdate(manifestId, session);
    const destination = await location(manifest.destination, session);
    assertBranchAccess(actor, destination);
    if (manifest.status !== "received") throw new ConflictError("Only a received manifest can be reconciled");
    const openExceptions = await ExceptionCase.countDocuments({ manifest: manifest._id, status: { $in: ["open", "in_progress"] } }).session(session);
    if (openExceptions > 0 && !input.overrideReason) throw new ConflictError(`${openExceptions} exception cases remain open; resolve them or record an authorized override`);
    if (openExceptions > 0) assertPermission(actor, PERMISSIONS.manifestOverride);
    const reconciled = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "received", version: manifest.version }, { $set: { status: "reconciled" }, $inc: { version: 1 } }, { new: true, session });
    if (!reconciled) throw new ConflictError("Manifest changed concurrently");
    await addStatusHistory(manifestId, "reconciled", actor, session, input.overrideReason);
    await auditLog(actor, { action: "manifest.reconciled", entityType: "Manifest", entityId: manifestId, oldValue: { status: "received", openExceptions }, newValue: { status: "reconciled", acceptedOpenExceptions: openExceptions }, reason: input.overrideReason, branchId: String(destination._id) }, session);
    return { manifestNumber: manifest.manifestNumber, status: "reconciled", openExceptions, overrideAccepted: openExceptions > 0, nextValidActions: openExceptions ? ["resolve_exceptions"] : ["close"] };
  });
}

export async function closeManifest(manifestId: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.manifestReconcile);
  return withTransaction(async (session) => {
    const manifest = await manifestForUpdate(manifestId, session);
    const destination = await location(manifest.destination, session);
    assertBranchAccess(actor, destination);
    if (manifest.status !== "reconciled") throw new ConflictError("Manifest must be reconciled before closure");
    const [open, stillLinked] = await Promise.all([
      ExceptionCase.countDocuments({ manifest: manifest._id, status: { $in: ["open", "in_progress"] } }).session(session),
      Shipment.countDocuments({ activeManifest: manifest._id }).session(session),
    ]);
    if (open) throw new ConflictError("Resolve all exception cases before closing the manifest");
    if (stillLinked) throw new ConflictError(`${stillLinked} shipments remain actively linked to this manifest; complete their custody recovery before closure`);
    const closed = await Manifest.findOneAndUpdate({ _id: manifest._id, status: "reconciled", version: manifest.version }, { $set: { status: "closed" }, $inc: { version: 1 } }, { new: true, session });
    if (!closed) throw new ConflictError("Manifest changed concurrently during closure");
    await BagOrContainer.updateMany({ activeManifest: manifest._id }, { $set: { status: "closed", closedAt: new Date() }, $unset: { activeManifest: "" }, $inc: { version: 1 } }, { session });
    await addStatusHistory(manifestId, "closed", actor, session);
    await auditLog(actor, { action: "manifest.closed", entityType: "Manifest", entityId: manifestId, oldValue: { status: "reconciled" }, newValue: { status: "closed" }, branchId: String(destination._id) }, session);
    return { manifestNumber: manifest.manifestNumber, status: "closed" };
  });
}
