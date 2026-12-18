import { Branch } from "@/models/core";
import { Shipment } from "@/models/operations";
import { DeliveryRun, DeliveryRunItem } from "@/models/delivery";
import { CashCollection } from "@/models/finance";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { shipmentListSchema, shipmentPatchSchema, shipmentCancelSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, NotFoundError } from "@/lib/domain/errors";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { idempotentScan, type DeviceContext } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { appendShipmentEvent } from "@/lib/domain/events";
import { auditLog } from "@/lib/security/audit";
import { reduceAccountBalance } from "@/lib/domain/ledger";

async function accessibleBranchIds(actor: ActorContext): Promise<string[] | null> {
  if (["super_admin", "national_operations"].includes(actor.role)) return null;
  const ids = new Set(actor.branchIds);
  if (actor.role === "regional_manager" && actor.regionIds.length) {
    const branches = await Branch.find({ region: { $in: actor.regionIds }, active: true }).select("_id").lean();
    branches.forEach((branch) => ids.add(String(branch._id)));
  }
  return [...ids];
}

export interface ShipmentListItem {
  _id: string; awbNumber: string; bookingDate: Date | string; updatedAt: Date | string; currentStatus: ShipmentStatus; serviceType: string;
  originBranch?: { name: string; code: string; city: string } | null; destinationBranch?: { name: string; code: string; city: string } | null; currentBranch?: { name: string; code: string; city: string } | null;
  receiverSnapshot: { name: string; city: string; state: string; mobile?: string; address?: string; pinCode?: string };
  currentCustody?: { name: string } | null; parcelDetails: { packages: number; category?: string; specialInstructions?: string };
  chargeableWeight?: number; deliveryAttemptCount?: number; activeDeliveryRun?: string | null;
  paymentSnapshot?: { paymentType: string; codAmount: number; amountDue: number; collectionStatus?: string };
  pricingSnapshot?: { total: number };
}
export interface ShipmentListResult { shipments: ShipmentListItem[]; total: number; page: number; pages: number; }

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
    ...(!rider ? { originBranch: branchLabel(shipment.originBranch), destinationBranch: branchLabel(shipment.destinationBranch), currentBranch: branchLabel(shipment.currentBranch), currentCustody: shipment.currentCustody ? { name: String(shipment.currentCustody.name) } : null, chargeableWeight: Number(shipment.chargeableWeight) } : {}),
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
    const branchIds = await accessibleBranchIds(actor);
    if (branchIds && !branchIds.length) return { shipments: [], total: 0, page: input.page, pages: 0 };
    if (branchIds) filter.$or = [{ originBranch: { $in: branchIds } }, { currentBranch: { $in: branchIds } }, { destinationBranch: { $in: branchIds } }];
  }
  if (input.awb) filter.awbNumber = new RegExp(`^${input.awb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
  if (input.status) filter.currentStatus = input.status;
  if (input.branchId) {
    if (actor.role !== "delivery_rider") {
      const branch = await Branch.findById(input.branchId).lean();
      if (!branch) throw new NotFoundError("Branch");
      assertBranchAccess(actor, branch);
    }
    filter.currentBranch = input.branchId;
  }
  if (input.from || input.to) filter.bookingDate = { ...(input.from ? { $gte: new Date(`${input.from}T00:00:00+05:30`) } : {}), ...(input.to ? { $lte: new Date(`${input.to}T23:59:59+05:30`) } : {}) };
  const financial = hasPermission(actor, PERMISSIONS.financeView) || hasPermission(actor, PERMISSIONS.bookingQuote) || hasPermission(actor, PERMISSIONS.reportsFinancial);
  const [shipments, total] = await Promise.all([
    Shipment.find(filter).populate("originBranch destinationBranch currentBranch", "name code city").sort({ bookingDate: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Shipment.countDocuments(filter),
  ]);
  return { shipments: (shipments as unknown as LooseShipment[]).map((shipment) => listProjection(shipment, actor, financial)), total, page: input.page, pages: Math.ceil(total / input.limit) };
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

export async function getShipmentDetail(awbOrId: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.shipmentView);
  const result = await getShipmentForActor(awbOrId, actor, true);
  if (actor.role === "delivery_rider") return {
    shipment: riderShipmentProjection(result.shipment), origin: result.origin ? { name: result.origin.name, code: result.origin.code, city: result.origin.city } : null,
    destination: result.destination ? { name: result.destination.name, code: result.destination.code, city: result.destination.city } : null,
    timeline: result.timeline.map((event) => ({ toStatus: event.toStatus, customerMessage: event.customerMessage, createdAt: event.createdAt, locationCity: event.locationCity })),
  };
  return result;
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
