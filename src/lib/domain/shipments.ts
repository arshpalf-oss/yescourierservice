import { Branch } from "@/models/core";
import { Shipment } from "@/models/operations";
import { DeliveryRun, DeliveryRunItem } from "@/models/delivery";
import { CashCollection } from "@/models/finance";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { shipmentListSchema, shipmentPatchSchema, shipmentCancelSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, canViewCustomerFinance, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, NotFoundError } from "@/lib/domain/errors";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { idempotentScan, type DeviceContext } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { appendShipmentEvent } from "@/lib/domain/events";
import { auditLog } from "@/lib/security/audit";
import { reduceAccountBalance } from "@/lib/domain/ledger";
import { scopeBranchIds } from "@/lib/domain/queries";

export interface ShipmentListItem {
  _id: string; awbNumber: string; bookingDate: Date | string; updatedAt: Date | string; currentStatus: ShipmentStatus; serviceType: string;
  originBranch?: { name: string; code: string; city: string } | null; destinationBranch?: { name: string; code: string; city: string } | null; currentBranch?: { name: string; code: string; city: string } | null;
  receiverSnapshot: { name: string; city: string; state: string; mobile?: string; address?: string; pinCode?: string };
  currentCustody?: { name: string } | null; parcelDetails: { packages: number; category?: string; specialInstructions?: string };
  chargeableWeight?: number; deliveryAttemptCount?: number; activeDeliveryRun?: string | null; expectedDeliveryDate?: Date | string | null; exceptionState?: string;
  paymentSnapshot?: { paymentType: string; codAmount: number; amountDue: number; collectionStatus?: string };
  pricingSnapshot?: { total: number };
}
export interface ShipmentListResult { shipments: ShipmentListItem[]; total: number; page: number; pages: number; truncated?: boolean; }

type LooseShipment = Record<string, any>;
function branchLabel(value: unknown) {
  if (!value || typeof value !== "object" || !("code" in value)) return null;
  const branch = value as Record<string, unknown>;
  return { name: String(branch.name ?? ""), code: String(branch.code ?? ""), city: String(branch.city ?? "") };
}
function listProjection(shipment: LooseShipment, actor: ActorContext, financial: boolean): ShipmentListItem {
  const receiver = shipment.receiverSnapshot ?? {}; const parcel = shipment.parcelDetails ?? {}; const payment = shipment.paymentSnapshot ?? {};
  const rider = actor.role === "delivery_rider";
  return {
    _id: String(shipment._id), awbNumber: String(shipment.awbNumber), bookingDate: shipment.bookingDate, updatedAt: shipment.updatedAt,
    currentStatus: shipment.currentStatus, serviceType: shipment.serviceType,
    ...(!rider ? { originBranch: branchLabel(shipment.originBranch), destinationBranch: branchLabel(shipment.destinationBranch), currentBranch: branchLabel(shipment.currentBranch), currentCustody: shipment.currentCustody ? { name: String(shipment.currentCustody.name) } : null, chargeableWeight: Number(shipment.chargeableWeight), expectedDeliveryDate: shipment.expectedDeliveryDate, exceptionState: String(shipment.exceptionState ?? "none") } : {}),
    receiverSnapshot: { name: String(receiver.name ?? ""), city: String(receiver.city ?? ""), state: String(receiver.state ?? ""), ...(rider ? { mobile: receiver.mobile, address: receiver.address, pinCode: receiver.pinCode } : {}) },
    parcelDetails: { packages: Number(parcel.packages ?? 1), category: parcel.category, ...(rider ? { specialInstructions: parcel.specialInstructions } : {}) },
    ...(rider ? { deliveryAttemptCount: Number(shipment.deliveryAttemptCount ?? 0), activeDeliveryRun: shipment.activeDeliveryRun ? String(shipment.activeDeliveryRun) : null } : {}),
    ...((rider || financial) ? { paymentSnapshot: { paymentType: String(payment.paymentType ?? ""), codAmount: Number(payment.codAmount ?? 0), amountDue: Number(payment.amountDue ?? 0), collectionStatus: payment.collectionStatus }, ...(!rider && financial ? { pricingSnapshot: { total: Number(shipment.pricingSnapshot?.total ?? 0) } } : {}) } : {}),
  };
}

export async function listShipments(actor: ActorContext, input: z.infer<typeof shipmentListSchema>): Promise<ShipmentListResult> {
  assertPermission(actor, PERMISSIONS.shipmentView);
  const filter: Record<string, unknown> = {};
  if (actor.role === "delivery_rider") {
    const runIds = await DeliveryRun.find({ rider: actor.userId }).distinct("_id");
    const shipmentIds = await DeliveryRunItem.find({ run: { $in: runIds } }).distinct("shipment");
    filter._id = { $in: shipmentIds };
  } else {
    const branchIds = await scopeBranchIds(actor);
    if (branchIds && !branchIds.length) return { shipments: [], total: 0, page: input.page, pages: 0 };
    if (branchIds) filter.$or = [{ originBranch: { $in: branchIds } }, { currentBranch: { $in: branchIds } }, { destinationBranch: { $in: branchIds } }];
  }
  if (input.awb) filter.awbNumber = new RegExp(`^${input.awb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
  if (input.pending) filter.currentStatus = { $nin: ["delivered", "returned_to_sender", "cancelled"] };
  if (input.status) filter.currentStatus = input.status;
  const searchConditions: Record<string, unknown>[] = [];
  if (input.q) {
    const pattern = new RegExp(input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    searchConditions.push({ $or: [{ awbNumber: pattern }, { "senderSnapshot.name": pattern }, { "senderSnapshot.mobile": pattern }, { "receiverSnapshot.name": pattern }, { "receiverSnapshot.mobile": pattern }, { "customerAccountSnapshot.customerCode": pattern }] });
  }
  if (input.customerId) searchConditions.push({ "customerAccountSnapshot.customerId": input.customerId });
  if (input.paymentType) searchConditions.push({ "paymentSnapshot.paymentType": input.paymentType });
  if (input.serviceType) searchConditions.push({ serviceType: input.serviceType });
  if (input.city) searchConditions.push({ "receiverSnapshot.city": new RegExp(`^${input.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
  if (input.pinCode) searchConditions.push({ "receiverSnapshot.pinCode": input.pinCode });
  if (input.ageing) {
    const now = Date.now(); const day = 86400000;
    if (input.ageing === "overdue") searchConditions.push({ expectedDeliveryDate: { $lt: new Date(now) } });
    if (input.ageing === "0-2") searchConditions.push({ bookingDate: { $gte: new Date(now - 3 * day) } });
    if (input.ageing === "3-7") searchConditions.push({ bookingDate: { $gte: new Date(now - 8 * day), $lt: new Date(now - 3 * day) } });
    if (input.ageing === "8-plus") searchConditions.push({ bookingDate: { $lt: new Date(now - 8 * day) } });
  }
  if (searchConditions.length) filter.$and = [...(Array.isArray(filter.$and) ? filter.$and : []), ...searchConditions];
  if (input.branchId) {
    if (actor.role !== "delivery_rider") {
      const branch = await Branch.findById(input.branchId).lean();
      if (!branch) throw new NotFoundError("Branch");
      assertBranchAccess(actor, branch);
    }
    filter.currentBranch = input.branchId;
  }
  if (input.from || input.to) filter.bookingDate = { ...(input.from ? { $gte: new Date(`${input.from}T00:00:00+05:30`) } : {}), ...(input.to ? { $lte: new Date(`${input.to}T23:59:59+05:30`) } : {}) };
  const financial = canViewCustomerFinance(actor);
  const exporting = input.format === "csv";
  const limit = exporting ? 5000 : input.limit;
  const [shipments, total] = await Promise.all([
    Shipment.find(filter).populate("originBranch destinationBranch currentBranch", "name code city").sort({ bookingDate: -1 }).skip(exporting ? 0 : (input.page - 1) * input.limit).limit(limit).lean(),
    Shipment.countDocuments(filter),
  ]);
  return { shipments: (shipments as unknown as LooseShipment[]).map((shipment) => listProjection(shipment, actor, financial)), total, page: exporting ? 1 : input.page, pages: Math.ceil(total / limit), ...(exporting ? { truncated: total > shipments.length } : {}) };
}

function riderShipmentProjection(shipment: Record<string, unknown>) {
  const receiver = (shipment.receiverSnapshot ?? {}) as Record<string, string>;
  const payment = (shipment.paymentSnapshot ?? {}) as Record<string, unknown>;
  const parcel = (shipment.parcelDetails ?? {}) as Record<string, unknown>;
  return {
    _id: shipment._id, awbNumber: shipment.awbNumber, currentStatus: shipment.currentStatus, serviceType: shipment.serviceType,
    receiverSnapshot: { name: receiver.name, mobile: receiver.mobile, address: receiver.address, city: receiver.city, state: receiver.state, pinCode: receiver.pinCode },
    parcelDetails: { category: parcel.category, packages: parcel.packages, specialInstructions: parcel.specialInstructions },
    paymentSnapshot: { paymentType: payment.paymentType, codAmount: payment.codAmount, amountDue: payment.amountDue, collectionStatus: payment.collectionStatus },
    deliveryAttemptCount: shipment.deliveryAttemptCount, activeDeliveryRun: shipment.activeDeliveryRun, bookingDate: shipment.bookingDate, updatedAt: shipment.updatedAt,
  };
}

export function shipmentDetailProjection(shipment: LooseShipment, actor: ActorContext) {
  const financial = canViewCustomerFinance(actor);
  const parcel = shipment.parcelDetails ?? {};
  return {
    _id: shipment._id, awbNumber: shipment.awbNumber, currentStatus: shipment.currentStatus, serviceType: shipment.serviceType,
    bookingDate: shipment.bookingDate, updatedAt: shipment.updatedAt, createdAt: shipment.createdAt,
    senderSnapshot: shipment.senderSnapshot, receiverSnapshot: shipment.receiverSnapshot,
    originBranch: shipment.originBranch, destinationBranch: shipment.destinationBranch, currentBranch: shipment.currentBranch,
    currentCustody: shipment.currentCustody, activeBagOrContainer: shipment.activeBagOrContainer, activeManifest: shipment.activeManifest,
    activeDeliveryRun: shipment.activeDeliveryRun, returnToOrigin: shipment.returnToOrigin,
    actualWeight: shipment.actualWeight, volumetricWeight: shipment.volumetricWeight, chargeableWeight: shipment.chargeableWeight,
    expectedDeliveryDate: shipment.expectedDeliveryDate, estimatedDeliveryMessage: shipment.estimatedDeliveryMessage,
    deliveryAttemptCount: shipment.deliveryAttemptCount, exceptionState: shipment.exceptionState,
    parcelDetails: { category: parcel.category, packages: parcel.packages, declaredValue: parcel.declaredValue, specialInstructions: parcel.specialInstructions, internalNotes: parcel.internalNotes, dimensions: parcel.dimensions },
    ...(financial ? { pricingSnapshot: shipment.pricingSnapshot, paymentSnapshot: shipment.paymentSnapshot, customerAccountSnapshot: shipment.customerAccountSnapshot, invoice: shipment.invoice } : {}),
  };
}

function shipmentEventProjection(event: LooseShipment) {
  return { _id: event._id, eventType: event.eventType, toStatus: event.toStatus, description: event.description, customerMessage: event.customerMessage,
    publicSafe: event.publicSafe, createdAt: event.createdAt, locationCity: event.locationCity, reason: event.reason,
    actor: event.actor ? { name: event.actor.name, role: event.actor.role } : undefined };
}

export async function getShipmentDetail(awbOrId: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.shipmentView);
  const result = await getShipmentForActor(awbOrId, actor, true);
  if (actor.role === "delivery_rider") return {
    shipment: riderShipmentProjection(result.shipment), origin: result.origin ? { name: result.origin.name, code: result.origin.code, city: result.origin.city } : null,
    destination: result.destination ? { name: result.destination.name, code: result.destination.code, city: result.destination.city } : null,
    timeline: result.timeline.map((event) => ({ toStatus: event.toStatus, customerMessage: event.customerMessage, createdAt: event.createdAt, locationCity: event.locationCity })),
  };
  return { shipment: shipmentDetailProjection(result.shipment as LooseShipment, actor), origin: result.origin, current: result.current, destination: result.destination,
    timeline: result.timeline.map((event) => shipmentEventProjection(event as LooseShipment)) };
}

export async function cancelShipment(id: string, input: z.infer<typeof shipmentCancelSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.bookingCancel);
  const initial = await Shipment.findById(id).lean();
  if (!initial) throw new NotFoundError("Shipment");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: id, action: "cancel", branchId: String(initial.currentBranch), payload: input, ...device }, async (session) => {
    const shipment = await Shipment.findById(id).session(session);
    if (!shipment) throw new NotFoundError("Shipment");
    const branch = await Branch.findById(shipment.currentBranch).session(session).lean();
    if (!branch) throw new NotFoundError("Current branch");
    assertBranchAccess(actor, branch);
    if (!["booked", "pickup_requested", "pickup_assigned"].includes(shipment.currentStatus)) throw new ConflictError("Only a booking that has not been accepted at origin can be cancelled");
    if (shipment.invoice) throw new ConflictError("Adjust or cancel the shipment invoice before cancelling the booking");
    const collections = await CashCollection.find({ shipment: shipment._id, status: { $ne: "cancelled" } }).session(session);
    if (collections.some((collection) => ["collected", "remitted", "reconciled"].includes(collection.status))) {
      throw new ConflictError("Collected funds require a finance refund/reversal before this booking can be cancelled");
    }
    const paymentType = String(shipment.paymentSnapshot?.paymentType ?? "");
    const customerId = shipment.customerAccountSnapshot?.customerId ? String(shipment.customerAccountSnapshot.customerId) : undefined;
    let reversedAmount = 0;
    if (["credit", "cod"].includes(paymentType)) {
      if (!customerId) throw new ConflictError("Credit/COD booking customer is missing; finance must reconcile the reservation before cancellation");
      reversedAmount = paymentType === "credit" ? Number(shipment.pricingSnapshot?.total ?? 0) : Number(shipment.paymentSnapshot?.codAmount ?? 0);
      if (!Number.isFinite(reversedAmount) || reversedAmount < 0) throw new ConflictError("Booking ledger reservation is invalid");
      await reduceAccountBalance(customerId, paymentType === "credit" ? "outstandingBalance" : "codOutstanding", reversedAmount, session);
    }
    const expected = collections.filter((collection) => collection.status === "expected");
    if (expected.length) {
      const cancelled = await CashCollection.updateMany({ _id: { $in: expected.map((collection) => collection._id) }, status: "expected" }, { $set: { status: "cancelled", reason: `Booking cancelled: ${input.reason}` } }, { session });
      if (cancelled.modifiedCount !== expected.length) throw new ConflictError("Expected collections changed concurrently; cancellation was not committed");
    }
    const updated = await transitionShipment({ shipment, actor, toStatus: "cancelled", eventType: "booking.cancelled", session, branchId: String(branch._id), branchName: branch.name,
      custodyType: "branch", custodyId: String(branch._id), description: "Booking cancelled before origin acceptance", customerMessage: "Booking cancelled", publicSafe: true,
      reason: input.reason, idempotencyKey: input.idempotencyKey, metadata: { locationCity: branch.city }, conditions: { currentStatus: shipment.currentStatus, invoice: null, activeManifest: null, activeDeliveryRun: null, activeBagOrContainer: null },
      set: { cancelledAt: new Date(), exceptionState: "resolved" } });
    await auditLog(actor, { action: "booking.cancelled", entityType: "Shipment", entityId: id, oldValue: { status: shipment.currentStatus }, newValue: { status: updated.currentStatus, reversedAmount, cancelledExpectedCollections: expected.length }, reason: input.reason, branchId: String(branch._id) }, session);
    return { awbNumber: shipment.awbNumber, status: updated.currentStatus, cancelledAt: updated.cancelledAt, reversedAmount };
  });
}

export async function updateShipmentDetails(id: string, input: z.infer<typeof shipmentPatchSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.shipmentUpdate);
  const initial = await Shipment.findById(id).lean();
  if (!initial) throw new NotFoundError("Shipment");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: id, action: "update_details", branchId: String(initial.currentBranch), payload: input, ...device }, async (session) => {
    const shipment = await Shipment.findById(id).session(session);
    if (!shipment) throw new NotFoundError("Shipment");
    const branch = await Branch.findById(shipment.currentBranch).session(session).lean();
    if (!branch) throw new NotFoundError("Current branch");
    assertBranchAccess(actor, branch);
    if (["delivered", "returned_to_sender", "cancelled"].includes(shipment.currentStatus)) throw new ConflictError("Terminal shipment details cannot be edited");
    const oldValue = { specialInstructions: shipment.parcelDetails.specialInstructions, internalNotes: shipment.parcelDetails.internalNotes };
    const set: Record<string, unknown> = {};
    if (input.specialInstructions !== undefined) set["parcelDetails.specialInstructions"] = input.specialInstructions;
    if (input.internalNotes !== undefined) set["parcelDetails.internalNotes"] = input.internalNotes;
    const updated = await Shipment.findOneAndUpdate({ _id: id, version: shipment.version, currentStatus: shipment.currentStatus }, { $set: set, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("Shipment changed concurrently");
    await appendShipmentEvent({ shipment: updated, actor, eventType: "shipment.details_updated", fromStatus: shipment.currentStatus as ShipmentStatus, toStatus: shipment.currentStatus as ShipmentStatus,
      locationId: String(branch._id), locationCity: branch.city, description: "Authorized shipment instructions updated", publicSafe: false, reason: input.reason,
      metadata: { changedFields: Object.keys(set) }, idempotencyKey: input.idempotencyKey }, session);
    await auditLog(actor, { action: "shipment.details_updated", entityType: "Shipment", entityId: id, oldValue, newValue: { specialInstructions: input.specialInstructions, internalNotes: input.internalNotes }, reason: input.reason, branchId: String(branch._id) }, session);
    return { awbNumber: updated.awbNumber, specialInstructions: updated.parcelDetails.specialInstructions, internalNotes: updated.parcelDetails.internalNotes };
  });
}
