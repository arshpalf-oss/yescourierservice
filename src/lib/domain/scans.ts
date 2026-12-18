import type { ClientSession } from "mongoose";
import { Branch, User } from "@/models/core";
import { Shipment } from "@/models/operations";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import type { scanShipmentSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, DomainError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { idempotentScan } from "@/lib/domain/idempotency";
import { transitionShipment } from "@/lib/domain/transition";
import { auditLog } from "@/lib/security/audit";
import { createException } from "@/lib/domain/exceptions";
import { scanPresentation } from "@/lib/domain/scan-presenter";

export type ScanShipmentInput = z.infer<typeof scanShipmentSchema>;
export interface DeviceContext { deviceId?: string; userAgent?: string; }

function wrongBranch(): never { throw new DomainError("This parcel is not at the scanned branch or hub", 409, "WRONG_BRANCH_SCAN"); }

async function performScan(input: ScanShipmentInput, actor: ActorContext, session: ClientSession, expectedId: string) {
  const branch = await Branch.findOne({ _id: input.branchId, active: true }).session(session).lean();
  if (!branch) throw new NotFoundError("Active branch");
  assertBranchAccess(actor, branch);
  const shipment = await Shipment.findById(expectedId).session(session);
  if (!shipment) throw new NotFoundError("Shipment");
  const branchId = String(branch._id);
  if (input.action === "accept_origin" || input.action === "pickup_assign" || input.action === "picked_up") {
    if (String(shipment.originBranch) !== branchId) wrongBranch();
  } else if (String(shipment.currentBranch) !== branchId) wrongBranch();

  let toStatus: ShipmentStatus;
  let eventType = `scan.${input.action}`;
  let description = `${input.action.replaceAll("_", " ")} recorded at ${branch.name}`;
  let set: Record<string, unknown> | undefined;
  let unset: Record<string, unknown> | undefined;
  let conditions: Record<string, unknown> | undefined;
  let custodyType: "branch" | "hub" | "rider" | "in_transit" | "customer" | undefined;
  let custodyId: string | undefined;
  let custodyName = `${branch.name} (${branch.code})`;
  let override = false;

  switch (input.action) {
    case "accept_origin":
      toStatus = "received_at_origin_branch";
      custodyType = branch.locationType === "hub" ? "hub" : "branch";
      conditions = { originBranch: branch._id, activeManifest: null, activeDeliveryRun: null };
      unset = { activeBagOrContainer: "", activeManifest: "", activeDeliveryRun: "" };
      description = `Parcel accepted at origin ${branch.name}`;
      break;
    case "inward":
      if (shipment.currentStatus !== "received_at_origin_branch") throw new ConflictError("Only an origin-accepted parcel can receive this inward scan");
      toStatus = "inward_received";
      custodyType = branch.locationType === "hub" ? "hub" : "branch";
      description = `Inward scan completed at ${branch.name}`;
      break;
    case "sort":
      if (!["inward_received", "received_at_transit_hub", "received_at_destination_branch", "held_at_branch"].includes(shipment.currentStatus)) throw new ConflictError("Parcel is not ready for sorting");
      toStatus = "sorted";
      custodyType = branch.locationType === "hub" ? "hub" : "branch";
      description = `Parcel sorted at ${branch.name}`;
      break;
    case "pickup_assign": {
      if (!input.assigneeId) throw new ValidationError("Select a rider for pickup assignment");
      const assignee = await User.findOne({ _id: input.assigneeId, active: true, role: "delivery_rider", branchIds: branch._id }).session(session).lean();
      if (!assignee) throw new ForbiddenError("The selected rider is not active at this branch");
      toStatus = "pickup_assigned"; custodyType = "rider"; custodyId = String(assignee._id); custodyName = assignee.name;
      description = `Pickup assigned to rider ${assignee.name}`;
      eventType = "pickup.assigned";
      break;
    }
    case "picked_up":
      if (shipment.currentStatus !== "pickup_assigned") throw new ConflictError("Pickup must be assigned before collection");
      if (shipment.currentCustody.type === "rider" && actor.role === "delivery_rider" && String(shipment.currentCustody.id) !== actor.userId) throw new ForbiddenError("This pickup is assigned to another rider");
      toStatus = "picked_up";
      description = `Parcel collected from sender by ${shipment.currentCustody.name}`;
      eventType = "pickup.completed";
      break;
    case "damage":
    case "missing":
    case "investigate":
      if (!input.reason?.trim()) throw new ValidationError("A reason is required to open an investigation");
      toStatus = "lost_or_damaged_investigation";
      set = { exceptionState: "investigation" };
      description = `${input.action} reported at ${branch.name}; investigation opened`;
      eventType = `exception.${input.action}`;
      break;
    case "override":
      assertPermission(actor, PERMISSIONS.shipmentOverride);
      if (!input.targetStatus || !input.reason?.trim()) throw new ValidationError("Target status and override reason are required");
      toStatus = input.targetStatus; override = true; set = { exceptionState: "resolved" };
      description = `Authorized status override at ${branch.name}`;
      eventType = "shipment.override";
      break;
    case "hand_over": {
      assertPermission(actor, PERMISSIONS.deliveryHandover);
      const runId = input.deliveryRunId || (shipment.activeDeliveryRun ? String(shipment.activeDeliveryRun) : undefined);
      if (!runId) throw new ConflictError("Shipment is not assigned to a delivery run");
      const { handoverDeliveryRunInternal } = await import("@/lib/domain/delivery");
      const result = await handoverDeliveryRunInternal(runId, [String(shipment._id)], actor, session, input.idempotencyKey);
      return { ...scanPresentation(result.status, shipment.awbNumber), action: input.action, message: "Parcel handed to the assigned rider" };
    }
    case "receive_from_rider": {
      assertPermission(actor, PERMISSIONS.deliveryHandover);
      const runId = shipment.activeDeliveryRun ? String(shipment.activeDeliveryRun) : undefined;
      if (!runId) throw new ConflictError("Shipment is not assigned to an active delivery run");
      const { returnDeliveryItemInternal } = await import("@/lib/domain/delivery");
      const result = await returnDeliveryItemInternal(runId, String(shipment._id), "branch", actor, session, input.reason || "Received back from rider at branch", input.idempotencyKey);
      return { ...scanPresentation(result.status, shipment.awbNumber), action: input.action, message: "Parcel received back from rider" };
    }
  }

  const oldValue = { status: shipment.currentStatus, custody: shipment.currentCustody, branch: String(shipment.currentBranch) };
  const updated = await transitionShipment({
    shipment, actor, toStatus, eventType, session, branchId, branchName: custodyName,
    custodyType, custodyId, description, reason: input.reason, idempotencyKey: input.idempotencyKey,
    metadata: { scanAction: input.action, deviceId: undefined, locationCity: branch.city }, set, unset, conditions, override,
    publicSafe: true,
  });
  if (["damage", "missing", "investigate"].includes(input.action)) {
    await createException({
      type: input.action === "damage" ? "damaged_parcel" : input.action === "missing" ? "lost_parcel_investigation" : "manual_investigation",
      severity: input.action === "missing" ? "critical" : "high", notes: input.reason!, branchId, shipmentId: String(shipment._id), awbNumber: shipment.awbNumber,
    }, actor, session);
  }
  await auditLog(actor, {
    action: `scan.${input.action}`, entityType: "Shipment", entityId: String(shipment._id), oldValue,
    newValue: { status: updated.currentStatus, custody: updated.currentCustody, branch: branchId }, reason: input.reason, branchId,
  }, session);
  return { ...scanPresentation(updated.currentStatus as ShipmentStatus, shipment.awbNumber), action: input.action, message: description };
}

export async function scanShipment(input: ScanShipmentInput, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.scanShipment);
  if (actor.role === "auditor") throw new ForbiddenError("Auditor accounts are read-only");
  const branch = await Branch.findOne({ _id: input.branchId, active: true }).lean();
  if (!branch) throw new NotFoundError("Active branch");
  assertBranchAccess(actor, branch);
  const code = input.code.trim().toUpperCase();
  const found = await Shipment.findOne({ awbNumber: code }).lean();
  if (!found) {
    await createException({ type: "unknown_awb", severity: "medium", notes: `Unknown AWB scanned: ${code.slice(0, 80)}`, branchId: input.branchId }, actor);
    throw new NotFoundError("Shipment AWB");
  }
  const shipmentId = String(found._id);
  try {
    return await idempotentScan({
      actor, idempotencyKey: input.idempotencyKey, entityType: "shipment", entityId: shipmentId,
      action: input.action, branchId: input.branchId, payload: { input, awbNumber: found.awbNumber }, ...device,
    }, (session) => performScan(input, actor, session, shipmentId));
  } catch (error) {
    const codeValue = error instanceof DomainError ? error.code : "";
    if (codeValue === "WRONG_BRANCH_SCAN" || codeValue === "CONFLICT") {
      const duplicate = error instanceof Error && error.message.startsWith("Shipment is already");
      await createException({
        type: codeValue === "WRONG_BRANCH_SCAN" ? "wrong_branch_scan" : duplicate ? "duplicate_scan" : "invalid_status_attempt",
        severity: codeValue === "WRONG_BRANCH_SCAN" ? "high" : "medium",
        notes: error instanceof Error ? error.message.slice(0, 1000) : "Scan operation conflict",
        branchId: input.branchId, shipmentId, awbNumber: found.awbNumber,
      }, actor);
    }
    throw error;
  }
}
