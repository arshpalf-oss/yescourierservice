import type { ClientSession } from "mongoose";
import { Branch } from "@/models/core";
import { Shipment, type IShipment } from "@/models/operations";
import { ReturnToOriginRecord } from "@/models/delivery";
import type { ActorContext } from "@/types/domain";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { getSettings } from "@/lib/domain/settings";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { transitionShipment } from "@/lib/domain/transition";
import { auditLog, notify } from "@/lib/security/audit";
import { idempotentScan, type DeviceContext } from "@/lib/domain/idempotency";

export async function initiateReturnInternal(
  shipment: IShipment & { _id: unknown }, actor: ActorContext, session: ClientSession,
  reason: string, customerApproved: boolean, approvalNote?: string, idempotencyKey?: string,
) {
  assertPermission(actor, PERMISSIONS.returnManage);
  if (reason.trim().length < 5) throw new ValidationError("A return reason of at least 5 characters is required");
  if (!["delivery_attempt_failed", "held_at_branch", "received_at_destination_branch"].includes(shipment.currentStatus)) throw new ConflictError("Only failed, held or destination-received parcels can begin return-to-origin");
  if (shipment.activeManifest || shipment.activeBagOrContainer) throw new ConflictError("Remove the parcel from its active bag and manifest before initiating return");
  const existing = await ReturnToOriginRecord.findOne({ shipment: shipment._id }).session(session).lean();
  if (existing) throw new ConflictError("A return-to-origin record already exists for this shipment");
  const [branch, settings] = await Promise.all([Branch.findById(shipment.currentBranch).session(session).lean(), getSettings()]);
  if (!branch) throw new NotFoundError("Current branch");
  assertBranchAccess(actor, branch);
  const canOverride = settings.delivery.overrideRoles.includes(actor.role);
  if (settings.delivery.returnTrigger === "never" && !canOverride) throw new ForbiddenError("Return-to-origin is disabled by current policy");
  if (settings.delivery.returnTrigger === "after_max_attempts" && shipment.deliveryAttemptCount < settings.delivery.maxDeliveryAttempts && !canOverride) {
    throw new ConflictError("The configured maximum delivery attempt threshold has not been reached");
  }
  if (settings.delivery.returnRequiresCustomerApproval) {
    if (!customerApproved) throw new ForbiddenError("Customer approval is required before return-to-origin");
    if (actor.role !== "customer_support" && !canOverride) throw new ForbiddenError("Only support or an authorized manager can record customer approval");
    if (!approvalNote || approvalNote.trim().length < 5) throw new ValidationError("Customer approval evidence/notes are required");
  }
  const returnNumber = await nextFormattedNumber(settings.operations.returnPrefix, "return", session);
  const [record] = await ReturnToOriginRecord.create([{
    returnNumber, shipment: shipment._id, fromBranch: shipment.currentBranch, toBranch: shipment.originBranch, reason: reason.trim(),
    requestedBy: actor.userId, approvedBy: customerApproved ? actor.userId : undefined,
    customerApprovalRequired: settings.delivery.returnRequiresCustomerApproval,
    customerApprovedAt: customerApproved ? new Date() : undefined, status: "initiated",
    history: [{ status: "initiated", at: new Date(), actorId: actor.userId, reason, customerApproved, approvalNote }],
  }], { session });
  if (!record) throw new ConflictError("Return record could not be created");
  const updated = await transitionShipment({
    shipment, actor, toStatus: "return_initiated", eventType: "return.initiated", session, branchId: String(branch._id), branchName: `${branch.name} (${branch.code})`,
    custodyType: branch.locationType === "hub" ? "hub" : "branch", custodyId: String(branch._id), description: `Return-to-origin ${returnNumber} initiated`,
    customerMessage: "Return to sender has been initiated", reason, idempotencyKey: idempotencyKey ? `${idempotencyKey}:return-initiated` : undefined,
    metadata: { returnId: String(record._id), returnNumber, locationCity: branch.city, customerApproved },
    conditions: { currentStatus: shipment.currentStatus, activeManifest: null, activeBagOrContainer: null },
    set: { returnToOrigin: record._id, exceptionState: "open" },
  });
  await auditLog(actor, { action: "return.initiated", entityType: "ReturnToOriginRecord", entityId: String(record._id), oldValue: { shipmentStatus: shipment.currentStatus }, newValue: { shipmentStatus: updated.currentStatus, returnNumber, customerApproved }, reason, branchId: String(branch._id) }, session);
  return { record, shipment: updated };
}

export async function initiateReturn(shipmentId: string, input: { reason: string; customerApproved: boolean; approvalNote?: string; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.returnManage);
  const initial = await Shipment.findById(shipmentId).lean();
  if (!initial) throw new NotFoundError("Shipment");
  if (initial.activeDeliveryRun) throw new ConflictError("The rider must return and reconcile the parcel to branch before return-to-origin");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId, action: "initiate_return", branchId: String(initial.currentBranch), payload: input, ...device }, async (session) => {
    const shipment = await Shipment.findById(shipmentId).session(session);
    if (!shipment) throw new NotFoundError("Shipment");
    if (shipment.activeDeliveryRun) throw new ConflictError("The parcel is still assigned to an active delivery run");
    const result = await initiateReturnInternal(shipment, actor, session, input.reason, input.customerApproved, input.approvalNote, input.idempotencyKey);
    return { returnId: String(result.record._id), returnNumber: result.record.returnNumber, status: result.shipment.currentStatus, nextValidActions: ["assign_return_bag", "assign_return_manifest"] };
  });
}

export async function completeReturn(returnId: string, input: { receivedByName: string; note?: string; idempotencyKey: string }, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.returnManage);
  const initial = await ReturnToOriginRecord.findById(returnId).lean();
  if (!initial) throw new NotFoundError("Return record");
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: String(initial.shipment), action: "complete_return", branchId: String(initial.toBranch), payload: input, ...device }, async (session) => {
    const [record, shipment] = await Promise.all([ReturnToOriginRecord.findById(returnId).session(session), Shipment.findById(initial.shipment).session(session)]);
    if (!record || !shipment) throw new NotFoundError("Return record or shipment");
    const branch = await Branch.findById(record.toBranch).session(session).lean();
    if (!branch) throw new NotFoundError("Origin branch");
    assertBranchAccess(actor, branch);
    if (record.status !== "received_origin" || shipment.currentStatus !== "received_at_origin_branch" || String(shipment.currentBranch) !== String(record.toBranch)) {
      throw new ConflictError("Return manifest must first be received at the original origin branch");
    }
    const updated = await transitionShipment({ shipment, actor, toStatus: "returned_to_sender", eventType: "return.completed", session,
      branchId: String(branch._id), branchName: input.receivedByName, custodyType: "customer", description: `Return ${record.returnNumber} completed; parcel handed to sender`,
      customerMessage: "Parcel returned to sender", reason: input.note, idempotencyKey: input.idempotencyKey, metadata: { returnId, returnNumber: record.returnNumber, locationCity: branch.city },
      conditions: { currentStatus: "received_at_origin_branch", currentBranch: record.toBranch, returnToOrigin: record._id }, set: { returnedAt: new Date(), exceptionState: "resolved" },
      unset: { activeDeliveryRun: "", activeManifest: "", activeBagOrContainer: "" } });
    record.status = "returned_to_sender";
    record.history.push({ status: "returned_to_sender", at: new Date(), actorId: actor.userId, receivedByName: input.receivedByName, note: input.note });
    await record.save({ session });
    await auditLog(actor, { action: "return.completed", entityType: "ReturnToOriginRecord", entityId: returnId, oldValue: { status: "received_origin" }, newValue: { status: record.status, shipmentStatus: updated.currentStatus }, reason: input.note, branchId: String(branch._id) }, session);
    await notify({ branchId: String(branch._id), type: "return.completed", title: `Return ${record.returnNumber} completed`, body: `${shipment.awbNumber} was handed to the sender.`, entityType: "Shipment", entityId: String(shipment._id) }, session);
    return { returnNumber: record.returnNumber, awbNumber: shipment.awbNumber, status: updated.currentStatus, returnedAt: updated.returnedAt };
  });
}
