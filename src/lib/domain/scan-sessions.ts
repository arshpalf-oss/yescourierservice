import { randomUUID } from "node:crypto";
import type { ClientSession } from "mongoose";
import { ScanItem, ScanSession } from "@/models/extensions";
import { Manifest, Shipment } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema, scanBulkItemSchema, scanReceiptFinalizeSchema, scanSessionCreateSchema, scanSessionStatusSchema } from "@/lib/validation/schemas";
import { deliveryAssignmentSchema, deliveryHandoverSchema, riderDeliverSchema, riderFailSchema, riderOutForDeliverySchema, riderReturnSchema, scanBagSchema, scanManifestSchema, scanShipmentSchema } from "@/lib/validation/schemas";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { branchForMutation } from "@/lib/domain/masters";
import { ConflictError, DomainError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog, notify } from "@/lib/security/audit";
import { payloadHash } from "@/lib/domain/idempotency";
import { getSettings } from "@/lib/domain/settings";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { scanShipment } from "@/lib/domain/scans";
import { scanBagCode, scanManifestCode } from "@/lib/domain/scan-codes";
import { assignShipmentsToDeliveryRun, handoverDeliveryRun, riderDeliver, riderFail, riderOutForDelivery, riderReturn } from "@/lib/domain/delivery";
import { receiveManifest } from "@/lib/domain/manifests";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";

type Loose = Record<string, any>;
type ListInput = z.infer<typeof adminListSchema>;
type ItemInput = z.infer<typeof scanBulkItemSchema>;
type Device = { deviceId?: string; userAgent?: string };
type Mode = "inbound" | "bag" | "manifest" | "receipt" | "drs" | "handover" | "delivery" | "booking" | "tracking";
type ItemStatus = "processing" | "accepted" | "duplicate" | "error" | "removed";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const TERMINAL_ITEM_STATES = new Set<ItemStatus>(["accepted", "duplicate", "removed"]);
const INACTIVE_REPLAY_STATES = new Set<ItemStatus>(["accepted", "duplicate", "error", "removed"]);
const RESERVED_PAYLOAD_KEYS = new Set(["code", "branchId", "sessionId", "action", "idempotencyKey"]);
const PROCESSING_LEASE_MS = 5 * 60 * 1000;
const MAX_SESSION_ITEMS = 5000;

function isStaleProcessing(item: Loose, now = Date.now()) {
  if (item.status !== "processing") return false;
  const started = item.processingStartedAt ? new Date(item.processingStartedAt).getTime() : Number.NaN;
  return !item.claimToken || !Number.isFinite(started) || started <= now - PROCESSING_LEASE_MS;
}

function cleanPayload(payload: Record<string, unknown> | undefined) {
  const value = { ...(payload ?? {}) };
  for (const key of RESERVED_PAYLOAD_KEYS) if (key in value) throw new ValidationError(`Payload field ${key} is controlled by the scan request`);
  return value;
}
function sessionDto(record: Loose) {
  const stored = record.context ?? {};
  // Internal replay hashes, claim bookkeeping and arbitrary Mixed data must not
  // become an API response merely because they share the session context.
  const context = {
    ...(stored.manifestId ? { manifestId: String(stored.manifestId) } : {}),
    ...(Array.isArray(stored.receivedAwbs) ? { receivedAwbs: stored.receivedAwbs.map(String) } : {}),
    ...(stored.receiptCompleted ? { receiptCompleted: true } : {}),
    ...(stored.receiptResult && typeof stored.receiptResult === "object" ? { receiptResult: stored.receiptResult } : {}),
    ...(stored.receiptPayload && typeof stored.receiptPayload === "object" ? { receiptPayload: stored.receiptPayload } : {}),
  };
  return {
    _id: String(record._id), sessionKey: record.sessionKey, mode: record.mode, status: record.status,
    branch: record.branch?._id ? { _id: String(record.branch._id), name: record.branch.name, code: record.branch.code } : String(record.branch),
    startedAt: record.startedAt, endedAt: record.endedAt, totalItems: Number(record.totalItems ?? 0), acceptedCount: Number(record.acceptedCount ?? 0),
    duplicateCount: Number(record.duplicateCount ?? 0), errorCount: Number(record.errorCount ?? 0), removedCount: Number(record.removedCount ?? 0), context, createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}
function itemDto(record: Loose | null) {
  if (!record) throw new ConflictError("Scan item result is unavailable; retry with the same idempotency key");
  return {
    _id: String(record._id), sequence: record.sequence, code: record.code, normalizedCode: record.normalizedCode, action: record.action,
    status: record.status, message: record.message, result: record.result ?? null, entityType: record.entityType,
    idempotencyKey: record.idempotencyKey, payload: record.payload ?? {},
    entityId: record.entityId ? String(record.entityId) : null, removedAt: record.removedAt, removalReason: record.removalReason,
    attemptCount: Number(record.attemptCount ?? 0), processingStartedAt: record.processingStartedAt, processingCompletedAt: record.processingCompletedAt,
    receiptFinalizedAt: record.receiptFinalizedAt, createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}
function modePermission(mode: Mode) {
  if (mode === "bag") return PERMISSIONS.scanBag;
  if (mode === "manifest" || mode === "receipt") return PERMISSIONS.scanManifest;
  if (mode === "tracking") return PERMISSIONS.shipmentView;
  if (mode === "drs") return PERMISSIONS.deliveryManage;
  if (mode === "handover") return PERMISSIONS.deliveryHandover;
  if (mode === "delivery") return PERMISSIONS.riderDelivery;
  return PERMISSIONS.scanShipment;
}
function assertMode(actor: ActorContext, mode: Mode) {
  assertPermission(actor, PERMISSIONS.scanBulk);
  assertPermission(actor, modePermission(mode));
}
async function sessionRecord(id: string, actor: ActorContext, mutation = false) {
  if (!OBJECT_ID.test(id)) throw new NotFoundError("Scan session");
  if (!hasPermission(actor, PERMISSIONS.scanBulk) && !hasPermission(actor, PERMISSIONS.auditView)) throw new ForbiddenError("Scan session access is restricted");
  const record = await ScanSession.findById(id).lean() as Loose | null;
  if (!record) throw new NotFoundError("Scan session");
  await branchForMutation(actor, String(record.branch?._id ?? record.branch));
  if (String(record.actor) !== actor.userId) {
    if (mutation) throw new ForbiddenError("Only the scanner who owns this session can change it");
    assertPermission(actor, PERMISSIONS.auditView);
  }
  return record;
}
async function sessionForUpdate(id: string, actor: ActorContext, session: ClientSession) {
  const record = await ScanSession.findById(id).session(session) as Loose | null;
  if (!record) throw new NotFoundError("Scan session");
  await branchForMutation(actor, String(record.branch?._id ?? record.branch), session);
  if (String(record.actor) !== actor.userId) throw new ForbiddenError("Only the scanner who owns this session can change it");
  return record;
}
async function freshSession(id: string) {
  const record = await ScanSession.findById(id).lean() as Loose | null;
  if (!record) throw new NotFoundError("Scan session");
  return record;
}
function unwrap(value: unknown): { result: Loose; duplicate: boolean } {
  if (value && typeof value === "object" && "data" in value && "duplicate" in value) {
    const envelope = value as { data: unknown; duplicate: unknown };
    return { result: (envelope.data && typeof envelope.data === "object" ? envelope.data : { value: envelope.data }) as Loose, duplicate: Boolean(envelope.duplicate) };
  }
  return { result: (value && typeof value === "object" ? value : { value }) as Loose, duplicate: false };
}
function errorMessage(error: unknown) {
  return error instanceof DomainError ? error.message : "The scan could not be completed. No successful result is claimed.";
}
function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

async function scanSessionReplay(key: string, hash: string, actor: ActorContext, session?: ClientSession) {
  const query = ScanSession.findOne({ idempotencyKey: key });
  if (session) query.session(session);
  const existing = await query.lean() as Loose | null;
  if (!existing) return null;
  if (String(existing.actor) !== actor.userId || existing.idempotencyRequestHash !== hash) throw new ConflictError("Scan-session idempotency key replay does not match the original request");
  await branchForMutation(actor, String(existing.branch?._id ?? existing.branch), session);
  return existing;
}

export async function createScanSession(input: z.infer<typeof scanSessionCreateSchema>, actor: ActorContext, device: Device = {}) {
  const mode = input.mode as Mode;
  assertMode(actor, mode);
  const hash = payloadHash({ branchId: input.branchId, mode, deviceId: input.deviceId ?? device.deviceId });
  if (input.idempotencyKey) {
    const existing = await scanSessionReplay(input.idempotencyKey, hash, actor);
    if (existing) return { session: sessionDto(existing), duplicate: true };
  }
  try {
    return await withTransaction(async (session) => {
      if (input.idempotencyKey) {
        const raced = await scanSessionReplay(input.idempotencyKey, hash, actor, session);
        if (raced) return { session: sessionDto(raced), duplicate: true };
      }
      await branchForMutation(actor, input.branchId, session);
      const settings = await getSettings();
      const sessionKey = await nextFormattedNumber(settings.operations.scanPrefix, "scan-session", session);
      const [record] = await ScanSession.create([{
        sessionKey, actor: actor.userId, branch: input.branchId, mode, status: "active", startedAt: new Date(), deviceId: input.deviceId ?? device.deviceId,
        totalItems: 0, acceptedCount: 0, duplicateCount: 0, errorCount: 0, removedCount: 0, version: 0, context: {},
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey, idempotencyRequestHash: hash } : {}),
      }], { session });
      if (!record) throw new ConflictError("Scan session could not be created");
      await auditLog(actor, { action: "scan_session.created", entityType: "ScanSession", entityId: String(record._id), newValue: { sessionKey, mode, branchId: input.branchId }, branchId: input.branchId }, session);
      return { session: sessionDto(record.toObject()), duplicate: false };
    });
  } catch (error: unknown) {
    if (input.idempotencyKey && isDuplicateKey(error)) {
      const existing = await scanSessionReplay(input.idempotencyKey, hash, actor);
      if (existing) return { session: sessionDto(existing), duplicate: true };
    }
    throw error;
  }
}

export async function listScanSessions(actor: ActorContext, input: ListInput) {
  if (!hasPermission(actor, PERMISSIONS.scanBulk) && !hasPermission(actor, PERMISSIONS.auditView)) throw new ForbiddenError("Scan session access is restricted");
  const filter: Loose = anyBranchScope(await scopeBranchIds(actor), ["branch"]);
  // Owners never bypass branch/active-location narrowing; auditors may read
  // other owners only inside that same operational scope.
  if (!hasPermission(actor, PERMISSIONS.auditView)) filter.actor = actor.userId;
  if (input.status) filter.status = input.status;
  if (input.branchId) { await branchForMutation(actor, input.branchId); filter.branch = input.branchId; }
  if (input.q) filter.sessionKey = new RegExp(input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const [records, total] = await Promise.all([
    ScanSession.find(filter).populate("branch", "name code").sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    ScanSession.countDocuments(filter),
  ]);
  return { sessions: records.map(sessionDto), total, page: input.page, pages: Math.ceil(total / input.limit) };
}

export async function getScanSession(id: string, actor: ActorContext) {
  const record = await sessionRecord(id, actor);
  const [items, itemTotal] = await Promise.all([ScanItem.find({ session: record._id }).sort({ sequence: 1 }).limit(5000).lean(), ScanItem.countDocuments({ session: record._id })]);
  return { session: sessionDto(record), items: items.map(itemDto), itemTotal, complete: itemTotal <= items.length };
}

export async function changeScanSessionStatus(id: string, input: z.infer<typeof scanSessionStatusSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.scanBulk);
  await sessionRecord(id, actor, true);
  return withTransaction(async (session) => {
    const record = await sessionForUpdate(id, actor, session);
    if (record.status === input.status) return { session: sessionDto(record.toObject()), duplicate: true };
    const allowed: Record<string, string[]> = { active: ["paused", "ended"], paused: ["active", "ended"], ended: [] };
    if (!allowed[record.status]?.includes(input.status)) throw new ConflictError(`Cannot move scan session from ${record.status} to ${input.status}`);
    if (input.status === "ended" && (!input.reason || input.reason.trim().length < 5)) throw new ValidationError("A reason is required to end a scan session");
    const processing = await ScanItem.countDocuments({ session: record._id, status: "processing" }).session(session);
    if (input.status === "ended" && processing) throw new ConflictError("Wait for, clean up, or retry processing items before ending this session");
    if (input.status === "ended" && record.mode === "receipt" && !record.context?.receiptCompleted) {
      const pending = await ScanItem.countDocuments({ session: record._id, status: "accepted", "result.pendingReceipt": true }).session(session);
      const legacyPending = (record.context?.receivedAwbs ?? []).length;
      if (pending || legacyPending) throw new ConflictError("Finalize the manifest receipt or remove pending AWBs before ending this session");
    }
    const updated = await ScanSession.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, {
      $set: { status: input.status, ...(input.status === "ended" ? { endedAt: new Date() } : {}) }, $inc: { version: 1 },
    }, { new: true, session });
    if (!updated) throw new ConflictError("Scan session changed concurrently");
    await auditLog(actor, { action: `scan_session.${input.status}`, entityType: "ScanSession", entityId: id, oldValue: { status: record.status }, newValue: { status: input.status }, reason: input.reason, branchId: String(record.branch) }, session);
    return { session: sessionDto(updated.toObject()), duplicate: false };
  });
}

async function shipmentForCode(code: string) {
  const shipment = await Shipment.findOne({ awbNumber: code }).lean();
  if (!shipment) throw new NotFoundError("Shipment AWB");
  return shipment;
}
function safeLookup(result: Awaited<ReturnType<typeof getShipmentForActor>>) {
  const shipment = result.shipment;
  return {
    awbNumber: shipment.awbNumber, currentStatus: shipment.currentStatus, bookingDate: shipment.bookingDate, updatedAt: shipment.updatedAt,
    currentCity: result.current?.city, destinationCity: result.destination?.city,
    timeline: result.timeline.filter((event) => event.publicSafe).map((event) => ({ status: event.toStatus, description: event.customerMessage ?? event.description, city: event.locationCity, createdAt: event.createdAt })),
  };
}
function actionPayload(input: ItemInput, extra: Record<string, unknown> = {}) {
  return { ...cleanPayload(input.payload), ...extra, code: input.code.trim(), branchId: input.branchId, action: input.action, idempotencyKey: input.idempotencyKey };
}

/** Execute only the existing authorized domain operation. No custody writes live here. */
async function performAction(mode: Mode, input: ItemInput, actor: ActorContext, scanSession: Loose, device: Device): Promise<{ result: Loose; message: string; duplicate: boolean; entityType?: string; entityId?: string; pendingReceipt?: boolean }> {
  const code = input.code.trim().toUpperCase();
  const payload = cleanPayload(input.payload);
  if (mode === "tracking") {
    if (input.action !== "lookup") throw new ValidationError("Tracking sessions support only the lookup action");
    const result = await getShipmentForActor(code, actor, true);
    return { result: safeLookup(result), message: "Shipment lookup completed", duplicate: false, entityType: "Shipment", entityId: String(result.shipment._id) };
  }
  if (mode === "receipt") {
    if (input.action !== "stage") throw new ValidationError("Receipt sessions support only the stage action");
    assertPermission(actor, PERMISSIONS.manifestReceive);
    const manifestId = String(payload.manifestId ?? "");
    if (!OBJECT_ID.test(manifestId)) throw new ValidationError("A manifest is required for receipt staging");
    if (scanSession.context?.manifestId && String(scanSession.context.manifestId) !== manifestId) throw new ConflictError("A receipt session cannot mix manifests");
    const manifest = await Manifest.findById(manifestId).lean();
    if (!manifest || String(manifest.destination) !== input.branchId || manifest.status !== "dispatched") throw new ConflictError("Manifest is not dispatched to this receipt branch");
    const shipment = await Shipment.findOne({ awbNumber: code, activeManifest: manifest._id }).lean();
    if (!shipment) throw new ConflictError("AWB is not expected in this manifest or its custody changed before receipt");
    return { result: { pendingReceipt: true, awbNumber: code, manifestId }, message: "AWB staged; finalize the manifest receipt to commit custody", duplicate: false, entityType: "Shipment", entityId: String(shipment._id), pendingReceipt: true };
  }
  if (mode === "bag") {
    if (!["add_shipment", "remove_shipment", "seal"].includes(input.action)) throw new ValidationError("Unsupported bag scan action");
    const parsed = scanBagSchema.parse(actionPayload(input));
    const result = unwrap(await scanBagCode(parsed, actor, device));
    return { ...result, message: String(result.result.message ?? "Bag scan recorded") };
  }
  if (mode === "manifest") {
    if (!["seal", "dispatch", "reconcile"].includes(input.action)) throw new ValidationError("Use a receipt session for manifest receipt; manifest sessions support seal, dispatch and reconcile");
    const parsed = scanManifestSchema.parse(actionPayload(input));
    const result = unwrap(await scanManifestCode(parsed, actor, device));
    return { ...result, message: String(result.result.message ?? "Manifest scan recorded") };
  }
  if (mode === "drs" || mode === "handover") {
    const shipment = await shipmentForCode(code);
    const shipmentId = String(shipment._id);
    const runId = String(payload.runId ?? payload.deliveryRunId ?? shipment.activeDeliveryRun ?? "");
    if (!OBJECT_ID.test(runId)) throw new ValidationError("A valid delivery run is required");
    const extra = Object.fromEntries(Object.entries(payload).filter(([key]) => !["runId", "deliveryRunId"].includes(key)));
    if (mode === "drs") {
      if (input.action !== "assign") throw new ValidationError("DRS sessions support only the assign action");
      const parsed = deliveryAssignmentSchema.parse({ ...extra, shipmentIds: [shipmentId], idempotencyKey: input.idempotencyKey });
      const result = unwrap(await assignShipmentsToDeliveryRun(runId, parsed, actor, device));
      return { ...result, message: String(result.result.message ?? "Delivery run assignment recorded"), entityType: "Shipment", entityId: shipmentId };
    }
    if (input.action !== "hand_over") throw new ValidationError("Handover sessions support only the hand_over action");
    const parsed = deliveryHandoverSchema.parse({ ...extra, shipmentIds: [shipmentId], idempotencyKey: input.idempotencyKey });
    const result = unwrap(await handoverDeliveryRun(runId, parsed, actor, device));
    return { ...result, message: String(result.result.message ?? "Delivery handover recorded"), entityType: "Shipment", entityId: shipmentId };
  }
  if (mode === "delivery") {
    const shipment = await shipmentForCode(code);
    const shipmentId = String(shipment._id);
    const extra = Object.fromEntries(Object.entries(payload).filter(([key]) => !["runId", "deliveryRunId"].includes(key)));
    if (input.action === "deliver") {
      const parsed = riderDeliverSchema.parse({ ...extra, idempotencyKey: input.idempotencyKey });
      const result = unwrap(await riderDeliver(shipmentId, parsed, actor, device));
      return { ...result, message: String(result.result.message ?? "Delivery recorded"), entityType: "Shipment", entityId: shipmentId };
    }
    if (input.action === "fail") {
      const parsed = riderFailSchema.parse({ ...extra, idempotencyKey: input.idempotencyKey });
      const result = unwrap(await riderFail(shipmentId, parsed, actor, device));
      return { ...result, message: String(result.result.message ?? "Failed delivery attempt recorded"), entityType: "Shipment", entityId: shipmentId };
    }
    if (input.action === "return" || input.action === "receive_from_rider") {
      const parsed = riderReturnSchema.parse({ ...extra, idempotencyKey: input.idempotencyKey });
      const result = unwrap(await riderReturn(shipmentId, parsed, actor, device));
      return { ...result, message: String(result.result.message ?? "Rider return recorded"), entityType: "Shipment", entityId: shipmentId };
    }
    if (input.action !== "out_for_delivery") throw new ValidationError("Unsupported rider delivery action");
    const parsed = riderOutForDeliverySchema.parse({ ...extra, idempotencyKey: input.idempotencyKey });
    const result = unwrap(await riderOutForDelivery(shipmentId, parsed, actor, device));
    return { ...result, message: String(result.result.message ?? "Out-for-delivery scan recorded"), entityType: "Shipment", entityId: shipmentId };
  }
  if (!["inbound", "booking"].includes(mode)) throw new ValidationError("Unsupported scan session mode");
  const parsed = scanShipmentSchema.parse(actionPayload(input));
  const result = unwrap(await scanShipment(parsed, actor, device));
  return { ...result, message: String(result.result.message ?? "Shipment scan recorded"), entityType: "Shipment", entityId: String(result.result.shipmentId ?? result.result._id ?? "") };
}

export async function cleanupStaleProcessing(id: string, actor: ActorContext, now = Date.now()) {
  await sessionRecord(id, actor, true);
  return withTransaction(async (session) => {
    const record = await sessionForUpdate(id, actor, session);
    if (!["active", "paused"].includes(record.status)) throw new ConflictError("Ended scan sessions cannot be changed");
    const candidates = await ScanItem.find({ session: record._id, status: "processing" }).session(session).lean() as Loose[];
    let cleaned = 0;
    const itemIds: string[] = [];
    for (const item of candidates) {
      if (!isStaleProcessing(item, now)) continue;
      const updated = await ScanItem.findOneAndUpdate({ _id: item._id, status: "processing", attemptCount: item.attemptCount, ...(item.claimToken ? { claimToken: item.claimToken } : { claimToken: { $exists: false } }) }, {
        $set: { status: "error", message: "Processing lease expired. Retry with the same idempotency key to reconcile the authorized domain operation.", result: { errorCode: "PROCESSING_LEASE_EXPIRED" }, processingCompletedAt: new Date(now) },
        $unset: { claimToken: "", processingStartedAt: "" },
      }, { new: true, session });
      if (updated) { cleaned += 1; itemIds.push(String(item._id)); }
    }
    if (!cleaned) return 0;
    const updatedSession = await ScanSession.findOneAndUpdate({ _id: record._id, version: record.version }, { $inc: { errorCount: cleaned, version: 1 } }, { new: true, session });
    if (!updatedSession) throw new ConflictError("Scan session changed while stale claims were being cleaned; retry the cleanup");
    await auditLog(actor, { action: "scan_session.stale_items_cleaned", entityType: "ScanSession", entityId: id, newValue: { cleaned, itemIds }, reason: "Processing lease expired; no domain outcome is assumed", branchId: String(record.branch) }, session);
    return cleaned;
  });
}

async function reserveItem(input: ItemInput, scanSession: Loose, hash: string, retry: boolean, actor: ActorContext) {
  try {
    return await withTransaction(async (session) => {
      const current = await sessionForUpdate(String(scanSession._id), actor, session);
      if (current.status !== "active") throw new ConflictError("Resume the scan session before adding or retrying items");
      if (String(current.mode) !== String(scanSession.mode)) throw new ConflictError("Scan session mode changed; reload before retrying");
      if (String(current.branch?._id ?? current.branch) !== input.branchId) throw new ForbiddenError("Item branch does not match the scan session");
      const existing = await ScanItem.findOne({ session: current._id, idempotencyKey: input.idempotencyKey }).session(session) as Loose | null;
      if (existing) {
        if (existing.requestHash !== hash) throw new ConflictError("Scan-item idempotency key was already used with a different payload");
        if (TERMINAL_ITEM_STATES.has(existing.status as ItemStatus)) return { item: existing, replay: true, execute: false };
        if (existing.status === "error" && !retry) return { item: existing, replay: true, execute: false };
        if (existing.status === "processing") {
          if (!retry) throw new ConflictError("This scan is already processing. Retry with the same key after the request finishes or use Resume.");
          if (!isStaleProcessing(existing)) throw new ConflictError("The processing lease is still active. Do not start a concurrent retry; use Resume after it expires.");
        }
        const claimed = await ScanItem.findOneAndUpdate({ _id: existing._id, status: existing.status, requestHash: hash, attemptCount: existing.attemptCount }, {
          $set: { status: "processing", message: "Processing authorized scan reconciliation", claimToken: randomUUID(), processingStartedAt: new Date() },
          $unset: { result: "", processingCompletedAt: "" }, $inc: { attemptCount: 1 },
        }, { new: true, session });
        if (!claimed) throw new ConflictError("Scan item changed concurrently; retry with the same key");
        if (existing.status === "error") {
          const decremented = await ScanSession.findOneAndUpdate({ _id: current._id, errorCount: { $gt: 0 } }, { $inc: { errorCount: -1, version: 1 } }, { new: true, session });
          if (!decremented) throw new ConflictError("Scan error counters do not reconcile; reload before retrying");
        }
        return { item: claimed, replay: false, execute: true };
      }
      const reserved = await ScanSession.findOneAndUpdate({ _id: current._id, status: "active" }, { $inc: { totalItems: 1, version: 1 } }, { new: true, session });
      if (!reserved) throw new ConflictError("Resume the scan session before adding items");
      if (reserved.totalItems > MAX_SESSION_ITEMS) throw new ConflictError(`A scan session is limited to ${MAX_SESSION_ITEMS} items; end it and start a new session`);
      const [created] = await ScanItem.create([{
        session: current._id, sequence: reserved.totalItems, code: input.code.trim(), normalizedCode: input.code.trim().toUpperCase(), action: input.action,
        status: "processing", message: "Processing scan", requestHash: hash, idempotencyKey: input.idempotencyKey, payload: cleanPayload(input.payload), claimToken: randomUUID(), processingStartedAt: new Date(), attemptCount: 1,
      }], { session });
      if (!created) throw new ConflictError("Scan item could not be reserved");
      return { item: created, replay: false, execute: true };
    });
  } catch (error: unknown) {
    // A duplicate-key abort can poison the current transaction. Re-read only
    // after it has ended; never turn a race into a second domain execution.
    if (isDuplicateKey(error)) {
      const raced = await ScanItem.findOne({ session: scanSession._id, idempotencyKey: input.idempotencyKey }).lean() as Loose | null;
      if (raced) {
        if (raced.requestHash !== hash) throw new ConflictError("Scan-item idempotency key was already used with a different payload");
        return { item: raced, replay: true, execute: false };
      }
    }
    throw error;
  }
}

async function finalizeItem(itemId: string, sessionId: string, claimToken: string, outcome: "accepted" | "duplicate" | "error", message: string, result: Loose, entityType?: string, entityId?: string, receiptCode?: string) {
  if (receiptCode && !OBJECT_ID.test(String(result.manifestId ?? ""))) throw new ConflictError("Receipt manifest reference is invalid");
  return withTransaction(async (session) => {
    const updated = await ScanItem.findOneAndUpdate({ _id: itemId, status: "processing", claimToken }, {
      $set: { status: outcome, message: message.slice(0, 1000), result, processingCompletedAt: new Date(), ...(entityType ? { entityType } : {}), ...(entityId && OBJECT_ID.test(entityId) ? { entityId } : {}) },
      $unset: { claimToken: "", processingStartedAt: "" },
    }, { new: true, session });
    if (!updated) throw new ConflictError("Scan item was claimed by another attempt; reload before retrying");
    const increment = outcome === "accepted" ? { acceptedCount: 1 } : outcome === "duplicate" ? { duplicateCount: 1 } : { errorCount: 1 };
    const sessionUpdate: Loose = { $inc: { ...increment, version: 1 } };
    if (receiptCode) {
      sessionUpdate.$addToSet = { "context.receivedAwbs": receiptCode };
      sessionUpdate.$set = { "context.manifestId": String(result.manifestId) };
    }
    const updatedSession = await ScanSession.findOneAndUpdate({ _id: sessionId, status: { $in: ["active", "paused"] } }, sessionUpdate, { new: true, session });
    if (!updatedSession) throw new ConflictError("Scan session changed before the item outcome could be saved");
    return updated.toObject() as Loose;
  });
}

export async function processScanItem(input: ItemInput, actor: ActorContext, device: Device = {}, options: { retry?: boolean } = {}) {
  let scanSession = await sessionRecord(input.sessionId, actor, true);
  assertMode(actor, scanSession.mode as Mode);
  if (String(scanSession.branch?._id ?? scanSession.branch) !== input.branchId) throw new ForbiddenError("Item branch does not match the scan session");
  const normalizedInput: ItemInput = { ...input, code: input.code.trim().toUpperCase(), payload: cleanPayload(input.payload) };
  const hash = payloadHash({ sessionId: input.sessionId, mode: scanSession.mode, code: normalizedInput.code, action: normalizedInput.action, branchId: input.branchId, payload: normalizedInput.payload });

  if (scanSession.status !== "active") {
    const existing = await ScanItem.findOne({ session: scanSession._id, idempotencyKey: input.idempotencyKey }).lean() as Loose | null;
    if (existing) {
      if (existing.requestHash !== hash) throw new ConflictError("Scan-item idempotency key was already used with a different payload");
      if (INACTIVE_REPLAY_STATES.has(existing.status as ItemStatus)) return { item: itemDto(existing), session: sessionDto(scanSession), duplicate: true, retryable: false, ...(existing.status === "error" ? { error: true } : {}) };
    }
    throw new ConflictError("Resume the scan session before retrying an unfinished item");
  }

  if (options.retry) {
    await cleanupStaleProcessing(input.sessionId, actor);
    scanSession = await sessionRecord(input.sessionId, actor, true);
  }
  const reserved = await reserveItem(normalizedInput, scanSession, hash, Boolean(options.retry), actor);
  if (!reserved.execute) return { item: itemDto(reserved.item), session: sessionDto(await freshSession(input.sessionId)), duplicate: true, retryable: reserved.item.status === "error", ...(reserved.item.status === "error" ? { error: true } : {}) };
  const item = reserved.item as Loose;
  const claimToken = String(item.claimToken ?? "");
  const executionInput: ItemInput = { ...normalizedInput, code: String(item.normalizedCode ?? normalizedInput.code), action: String(item.action ?? normalizedInput.action), payload: (item.payload ?? normalizedInput.payload) as Record<string, unknown> | undefined };
  let performed: Awaited<ReturnType<typeof performAction>>;
  try {
    performed = await performAction(scanSession.mode as Mode, executionInput, actor, scanSession, device);
  } catch (error: unknown) {
    let finalized: Loose;
    try {
      finalized = await finalizeItem(String(item._id), input.sessionId, claimToken, "error", errorMessage(error), { errorCode: error instanceof DomainError ? error.code : "SCAN_ERROR" });
    } catch {
      throw new ConflictError("The scan outcome could not be saved. Retry with the same idempotency key so the authorized domain replay can be reconciled; do not assume the scan failed or succeeded.");
    }
    await notify({ branchId: input.branchId, type: "scan.exception", severity: error instanceof DomainError && error.code === "WRONG_BRANCH_SCAN" ? "high" : "medium", title: `Scan error for ${input.code.trim().toUpperCase()}`, body: `${input.action} could not be completed: ${errorMessage(error).slice(0, 500)}`, entityType: "ScanItem", entityId: String(item._id), entityUrl: `/admin/scan?session=${input.sessionId}`, dedupeKey: `scan-item:${String(item._id)}:error:${String(finalized.updatedAt ?? "")}` });
    return { item: itemDto(finalized), session: sessionDto(await freshSession(input.sessionId)), duplicate: false, error: true, retryable: true };
  }
  let finalized: Loose;
  try {
    finalized = await finalizeItem(String(item._id), input.sessionId, claimToken, performed.duplicate ? "duplicate" : "accepted", performed.message, { ...performed.result, replayed: performed.duplicate }, performed.entityType, performed.entityId, performed.pendingReceipt ? input.code.trim().toUpperCase() : undefined);
  } catch {
    throw new ConflictError("The authorized scan may have committed, but its session result was not saved. Retry with the same idempotency key to reconcile the domain replay; do not scan a new operation.");
  }
  return { item: itemDto(finalized), session: sessionDto(await freshSession(input.sessionId)), duplicate: performed.duplicate };
}

export async function finalizeReceiptSession(id: string, input: z.infer<typeof scanReceiptFinalizeSchema>, actor: ActorContext, device: Device = {}) {
  await sessionRecord(id, actor, true);
  assertMode(actor, "receipt");
  assertPermission(actor, PERMISSIONS.manifestReceive);
  if (input.damagedAwbs.length > MAX_SESSION_ITEMS) throw new ValidationError(`A bulk receipt is limited to ${MAX_SESSION_ITEMS} damaged AWBs`);

  // A duplicate-key race aborts the whole caller-owned transaction. Retry the
  // complete finalization once so the winner's session replay can be returned.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withTransaction(async (session) => {
        const record = await sessionForUpdate(id, actor, session);
        if (record.mode !== "receipt") throw new ConflictError("This session is not a receipt session");
        if (record.context?.manifestId && String(record.context.manifestId) !== input.manifestId) throw new ConflictError("Manifest does not match the staged receipt session");
        const processing = await ScanItem.countDocuments({ session: record._id, status: "processing" }).session(session);
        if (processing) throw new ConflictError("Wait for, clean up, or retry all processing items before finalizing receipt");

        // Derive the batch from durable items, not a Set in session context.
        // Repeated physical scans therefore retain the existing duplicate-AWB
        // discrepancy semantics in receiveManifest.
        const items = await ScanItem.find({ session: record._id, status: "accepted" }).sort({ sequence: 1 }).limit(MAX_SESSION_ITEMS + 1).session(session).lean() as Loose[];
        if (items.length > MAX_SESSION_ITEMS) throw new ConflictError("This receipt exceeds the atomic bulk limit; use the authorized manifest receipt workflow");
        if (!items.length) throw new ConflictError("Stage at least one AWB before finalizing receipt");
        for (const item of items) {
          const itemManifest = String(item.result?.manifestId ?? record.context?.manifestId ?? "");
          if (itemManifest !== input.manifestId) throw new ConflictError("A staged item belongs to a different manifest; remove it before finalizing");
          const pending = item.result?.pendingReceipt === true;
          const finalized = item.result?.receiptFinalized === true || Boolean(item.receiptFinalizedAt);
          if (pending === finalized) throw new ConflictError("A staged item has an inconsistent finalization marker; manual reconciliation is required");
        }
        const receivedAwbs = items.map((item) => String(item.normalizedCode).toUpperCase()).sort();
        const damagedAwbs = [...new Set(input.damagedAwbs.map((awb) => awb.trim().toUpperCase()))].sort();
        const normalizedInput = { manifestId: input.manifestId, receivedAwbs, damagedAwbs, notes: input.notes, idempotencyKey: input.idempotencyKey };
        const hash = payloadHash(normalizedInput);
        const receiptPayload = { manifestId: input.manifestId, damagedAwbs, notes: input.notes ?? "", idempotencyKey: input.idempotencyKey };

        if (record.status === "ended") {
          if (record.context?.receiptCompleted && record.context?.receiptRequestHash === hash) return { session: sessionDto(record.toObject()), result: record.context.receiptResult ?? {}, duplicate: true };
          throw new ConflictError("Receipt session is already ended with a different request or payload");
        }
        if (!["active", "paused"].includes(record.status)) throw new ConflictError("Receipt session is not available for finalization");
        if (record.context?.receiptCompleted && record.context?.receiptRequestHash !== hash) throw new ConflictError("A different receipt payload was already completed for this session");

        // receiveManifest keeps its existing whole-manifest custody, discrepancy,
        // and idempotency behavior, but now joins this caller-owned transaction.
        const result = unwrap(await receiveManifest(input.manifestId, normalizedInput, actor, device, session));
        const finalizedAt = new Date();
        const pendingIds = items.filter((item) => item.result?.pendingReceipt === true).map((item) => item._id);
        if (pendingIds.length) {
          const finalizedItems = await ScanItem.updateMany({ _id: { $in: pendingIds }, status: "accepted", "result.pendingReceipt": true, receiptFinalizedAt: { $exists: false } }, {
            $set: { "result.pendingReceipt": false, "result.receiptFinalized": true, receiptFinalizedAt: finalizedAt },
          }, { session });
          if (finalizedItems.modifiedCount !== pendingIds.length) throw new ConflictError("Staged items changed during receipt; the whole finalization was rolled back");
        }
        const updated = await ScanSession.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, {
          $set: { status: "ended", endedAt: finalizedAt, "context.receiptCompleted": true, "context.receiptRequestHash": hash,
            "context.receiptResult": result.result, "context.receiptPayload": receiptPayload, "context.receiptFinalizedAt": finalizedAt, "context.manifestId": input.manifestId,
            "context.receivedAwbs": [...new Set(receivedAwbs)] }, $inc: { version: 1 },
        }, { new: true, session });
        if (!updated) throw new ConflictError("Scan session changed while receipt was being finalized; the whole finalization was rolled back");
        await auditLog(actor, { action: "scan_session.receipt_finalized", entityType: "ScanSession", entityId: id, newValue: { manifestId: input.manifestId, receivedAwbs, result: result.result }, reason: input.notes, branchId: String(record.branch) }, session);
        return { session: sessionDto(updated.toObject()), result: result.result, duplicate: result.duplicate };
      });
    } catch (error: unknown) {
      if (attempt === 0 && isDuplicateKey(error)) continue;
      throw error;
    }
  }
  throw new ConflictError("Receipt finalization could not be reconciled; retry with the same idempotency key");
}

export async function removeScanItem(sessionId: string, itemId: string, reason: string, actor: ActorContext) {
  await sessionRecord(sessionId, actor, true);
  assertPermission(actor, PERMISSIONS.scanBulk);
  assertPermission(actor, PERMISSIONS.manifestReceive);
  if (reason.trim().length < 5 || reason.trim().length > 1000) throw new ValidationError("A removal reason between 5 and 1000 characters is required");
  return withTransaction(async (session) => {
    const record = await sessionForUpdate(sessionId, actor, session);
    if (!["active", "paused"].includes(record.status)) throw new ConflictError("Committed or ended scan sessions cannot be edited");
    if (record.mode !== "receipt") throw new ConflictError("Only pending receipt staging can be removed");
    const item = await ScanItem.findOne({ _id: itemId, session: record._id }).session(session) as Loose | null;
    if (!item) throw new NotFoundError("Scan item");
    if (item.status !== "accepted" || item.result?.pendingReceipt !== true || item.receiptFinalizedAt) throw new ConflictError("Only unfinalized receipt staging can be removed; committed custody scans require the authorized reversal workflow");
    const updated = await ScanItem.findOneAndUpdate({ _id: item._id, status: "accepted", "result.pendingReceipt": true, receiptFinalizedAt: { $exists: false } }, {
      $set: { status: "removed", removedAt: new Date(), removalReason: reason.trim(), removedBy: actor.userId },
    }, { new: true, session });
    if (!updated) throw new ConflictError("Scan item changed concurrently; receipt finalization may have committed");

    // Recompute the summary from remaining items so removing one of several
    // duplicate AWBs does not erase the other pending scans.
    const remaining = await ScanItem.find({ session: record._id, status: "accepted", "result.pendingReceipt": true }).session(session).lean() as Loose[];
    const receivedAwbs = [...new Set(remaining.map((entry) => String(entry.normalizedCode).toUpperCase()))].sort();
    const updatedSession = await ScanSession.findOneAndUpdate({ _id: record._id, status: record.status, version: record.version, acceptedCount: { $gt: 0 } }, {
      $set: { "context.receivedAwbs": receivedAwbs }, $inc: { acceptedCount: -1, removedCount: 1, version: 1 },
    }, { new: true, session });
    if (!updatedSession) throw new ConflictError("Scan session changed during removal; no pending item was removed");
    await auditLog(actor, { action: "scan_item.removed", entityType: "ScanItem", entityId: String(item._id), oldValue: { status: "accepted", code: item.normalizedCode }, newValue: { status: "removed" }, reason: reason.trim(), branchId: String(record.branch) }, session);
    return { item: itemDto(updated.toObject()), session: sessionDto(updatedSession.toObject()) };
  });
}

// Kept exported for focused contract tests without exposing database internals.
export const scanSessionContract = { OBJECT_ID, TERMINAL_ITEM_STATES, PROCESSING_LEASE_MS, MAX_SESSION_ITEMS, cleanPayload, errorMessage, isStaleProcessing };
