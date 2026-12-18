import { Branch } from "@/models/core";
import { BagOrContainer, Manifest, Shipment } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import type { scanBagSchema, scanManifestSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { DomainError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { createException } from "@/lib/domain/exceptions";
import { addShipmentToBag, removeShipmentFromBag, sealBag, type DeviceContext } from "@/lib/domain/bags";
import { dispatchManifest, receiveManifest, reconcileManifest, sealManifest } from "@/lib/domain/manifests";

async function scannedBranch(id: string, actor: ActorContext) {
  const branch = await Branch.findOne({ _id: id, active: true }).lean();
  if (!branch) throw new NotFoundError("Active branch");
  assertBranchAccess(actor, branch);
  return branch;
}

export async function scanBagCode(input: z.infer<typeof scanBagSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.scanBag);
  await scannedBranch(input.branchId, actor);
  const code = input.code.trim().toUpperCase();
  const bag = await BagOrContainer.findOne({ $or: [{ code }, { barcodeData: input.code.trim() }] }).lean();
  if (!bag) {
    await createException({ type: "unscannable_label", notes: `Unknown bag/container code: ${code.slice(0, 80)}`, branchId: input.branchId }, actor);
    throw new NotFoundError("Bag or container");
  }
  if (String(bag.origin) !== input.branchId) {
    await createException({ type: "wrong_branch_scan", severity: "high", notes: "Bag scanned outside its current origin", branchId: input.branchId, bagId: String(bag._id) }, actor);
    throw new DomainError("Bag is not at the scanned branch", 409, "WRONG_BRANCH_SCAN");
  }
  if (input.action === "seal") return sealBag(String(bag._id), { idempotencyKey: input.idempotencyKey }, actor, device);
  if (!input.shipmentCode) throw new ValidationError("Shipment AWB is required for this bag action");
  const shipment = await Shipment.findOne({ awbNumber: input.shipmentCode.trim().toUpperCase() }).lean();
  if (!shipment) {
    await createException({ type: "unknown_awb", notes: `Unknown AWB scanned: ${input.shipmentCode.slice(0, 80)}`, branchId: input.branchId, bagId: String(bag._id) }, actor);
    throw new NotFoundError("Shipment AWB");
  }
  if (input.action === "add_shipment") return addShipmentToBag(String(bag._id), { shipmentId: String(shipment._id), idempotencyKey: input.idempotencyKey, reason: input.reason }, actor, device);
  return removeShipmentFromBag(String(bag._id), String(shipment._id), { idempotencyKey: input.idempotencyKey, reason: input.reason }, actor, device);
}

export async function scanManifestCode(input: z.infer<typeof scanManifestSchema>, actor: ActorContext, device: DeviceContext = {}) {
  assertPermission(actor, PERMISSIONS.scanManifest);
  await scannedBranch(input.branchId, actor);
  const manifest = await Manifest.findOne({ manifestNumber: input.code.trim().toUpperCase() }).lean();
  if (!manifest) {
    await createException({ type: "unscannable_label", notes: `Unknown manifest code: ${input.code.slice(0, 80)}`, branchId: input.branchId }, actor);
    throw new NotFoundError("Manifest");
  }
  const expectedBranch = ["receive", "reconcile"].includes(input.action) ? manifest.destination : manifest.origin;
  if (String(expectedBranch) !== input.branchId) {
    await createException({ type: "wrong_branch_scan", severity: "high", notes: "Manifest scanned at the wrong origin/destination", branchId: input.branchId, manifestId: String(manifest._id) }, actor);
    throw new DomainError("Manifest is not at the scanned branch", 409, "WRONG_BRANCH_SCAN");
  }
  const id = String(manifest._id);
  if (input.action === "seal") {
    if (input.expectedParcelCount === undefined) throw new ValidationError("Verified parcel count is required");
    return sealManifest(id, { expectedParcelCount: input.expectedParcelCount, overrideReason: input.overrideReason, idempotencyKey: input.idempotencyKey }, actor, device);
  }
  if (input.action === "dispatch") return dispatchManifest(id, { overrideReason: input.overrideReason, idempotencyKey: input.idempotencyKey }, actor, device);
  if (input.action === "receive") return receiveManifest(id, { receivedAwbs: input.receivedAwbs, damagedAwbs: input.damagedAwbs, notes: input.notes, idempotencyKey: input.idempotencyKey }, actor, device);
  return reconcileManifest(id, { overrideReason: input.overrideReason, idempotencyKey: input.idempotencyKey }, actor, device);
}
