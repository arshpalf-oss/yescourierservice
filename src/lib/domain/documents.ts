import { createHash, randomUUID } from "node:crypto";
import type { ClientSession } from "mongoose";
import { DocumentAttachment, EWayBillRecord, HouseholdGoodsBooking, LoadIntimation, ThirdPartyConsent } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { documentAttachmentSchema } from "@/lib/validation/schemas";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { providers } from "@/lib/integrations/providers";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { visibleRecord } from "@/lib/domain/load-household";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";

type Loose = Record<string, any>;
type AttachmentInput = z.infer<typeof documentAttachmentSchema>;
const ENTITY_TYPES = new Set(["Shipment", "HouseholdGoodsBooking", "ThirdPartyConsent", "EWayBillRecord", "LoadIntimation"]);

async function authorizeEntity(entityType: string, entityId: string, actor: ActorContext): Promise<{ branchId: string }> {
  if (!ENTITY_TYPES.has(entityType)) throw new ValidationError("Unsupported document entity type");
  if (entityType === "Shipment") {
    assertPermission(actor, PERMISSIONS.shipmentView);
    const result = await getShipmentForActor(entityId, actor);
    return { branchId: String(result.shipment.currentBranch) };
  }
  if (entityType === "HouseholdGoodsBooking") {
    assertPermission(actor, PERMISSIONS.householdGoodsView);
    const record = await visibleRecord(HouseholdGoodsBooking, entityId, actor, ["origin", "destination"]);
    return { branchId: String(record.origin) };
  }
  if (entityType === "ThirdPartyConsent") {
    assertPermission(actor, PERMISSIONS.consentView);
    const record = await visibleRecord(ThirdPartyConsent, entityId, actor, ["branch"]);
    return { branchId: String(record.branch) };
  }
  if (entityType === "EWayBillRecord") {
    assertPermission(actor, PERMISSIONS.ewayBillView);
    const record = await visibleRecord(EWayBillRecord, entityId, actor, ["branch"]);
    return { branchId: String(record.branch) };
  }
  assertPermission(actor, PERMISSIONS.loadIntimationView);
  const record = await visibleRecord(LoadIntimation, entityId, actor, ["origin", "destination"]);
  return { branchId: String(record.origin) };
}

function validateBytes(input: AttachmentInput, data: Uint8Array) {
  if (data.byteLength !== input.sizeBytes) throw new ValidationError("Declared file size does not match the uploaded content");
  if (data.byteLength < 1 || data.byteLength > 25_000_000) throw new ValidationError("File size is outside the supported limit");
  const bytes = Buffer.from(data);
  const valid = input.mimeType === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-" :
    input.mimeType === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff :
      input.mimeType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
        bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  if (!valid) throw new ValidationError("File content does not match the declared MIME type");
  return createHash("sha256").update(bytes).digest("hex");
}

function attachmentDto(record: Loose) {
  return { _id: String(record._id), entityType: record.entityType, entityId: String(record.entityId), kind: record.kind, originalName: record.originalName,
    mimeType: record.mimeType, sizeBytes: record.sizeBytes, sha256: record.sha256, status: record.status, provider: record.provider,
    uploadedBy: String(record.uploadedBy), createdAt: record.createdAt, failureReason: record.failureReason };
}

export async function uploadDocumentAttachment(input: AttachmentInput, data: Uint8Array, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.documentManage);
  const { branchId } = await authorizeEntity(input.entityType, input.entityId, actor);
  if (!providers.storage.enabled) throw new ConflictError("Document storage is disabled. No file was uploaded; configure a storage provider before enabling document or POD capture.");
  const hash = validateBytes(input, data);
  if (input.sha256 && input.sha256.toLowerCase() !== hash) throw new ValidationError("File hash does not match the declared SHA-256");
  const safeName = input.originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  const key = `ycs/${input.entityType}/${input.entityId}/${randomUUID()}-${safeName}`;
  let storedKey = "";
  try {
    const stored = await providers.storage.put({ key, contentType: input.mimeType, data });
    storedKey = stored.key;
    return await withTransaction(async (session) => {
      const [record] = await DocumentAttachment.create([{ entityType: input.entityType, entityId: input.entityId, branch: branchId, kind: input.kind,
        provider: "configured", storageKey: storedKey, originalName: input.originalName, mimeType: input.mimeType, sizeBytes: input.sizeBytes,
        sha256: hash, status: "available", uploadedBy: actor.userId }], { session });
      if (!record) throw new ConflictError("Attachment metadata could not be saved");
      await auditLog(actor, { action: "document.uploaded", entityType: "DocumentAttachment", entityId: String(record._id), newValue: { entityType: input.entityType, entityId: input.entityId, kind: input.kind, originalName: input.originalName, sizeBytes: input.sizeBytes, sha256: hash }, branchId }, session);
      return { attachment: attachmentDto(record), stored: true, message: "File stored and attachment metadata saved" };
    });
  } catch (error) {
    // Compensate for an external object if the database transaction did not commit.
    if (storedKey) await providers.storage.remove(storedKey).catch(() => undefined);
    throw error;
  }
}

export async function listDocumentAttachments(entityType: string, entityId: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.documentView);
  await authorizeEntity(entityType, entityId, actor);
  const ids = await scopeBranchIds(actor);
  const records = await DocumentAttachment.find({ ...anyBranchScope(ids, ["branch"]), entityType, entityId }).sort({ createdAt: -1 }).limit(200).lean();
  return { attachments: records.map(attachmentDto) };
}

export async function getDocumentAttachment(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.documentView);
  const record = await DocumentAttachment.findById(id).lean() as Loose | null;
  if (!record) throw new NotFoundError("Document attachment");
  await authorizeEntity(record.entityType, String(record.entityId), actor);
  return attachmentDto(record);
}

export async function downloadDocumentAttachment(id: string, actor: ActorContext) {
  const record = await DocumentAttachment.findById(id).lean() as Loose | null;
  if (!record) throw new NotFoundError("Document attachment");
  await getDocumentAttachment(id, actor);
  if (record.status !== "available" || !record.storageKey) throw new ConflictError("This attachment is not available for download");
  if (!providers.storage.enabled || !providers.storage.get) throw new ConflictError("The configured storage provider does not support authorized downloads");
  const file = await providers.storage.get(record.storageKey);
  return { ...file, attachment: attachmentDto(record) };
}

/** Validate browser-supplied proof keys against server-owned attachment metadata. */
export async function assertProofAttachment(storageKey: string | undefined, shipmentId: string, kind: "signature" | "photo", actor: ActorContext, session?: ClientSession) {
  if (!storageKey) return;
  if (!providers.storage.enabled) throw new ForbiddenError("Proof media storage is disabled");
  const query = DocumentAttachment.findOne({ storageKey, entityType: "Shipment", entityId: shipmentId, kind, status: "available", uploadedBy: actor.userId });
  if (session) query.session(session);
  const record = await query.lean();
  if (!record) throw new ForbiddenError("Proof media must be uploaded through the authorized document workflow");
  await authorizeEntity("Shipment", shipmentId, actor);
}
