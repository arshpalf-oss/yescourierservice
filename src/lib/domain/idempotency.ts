import type { ClientSession } from "mongoose";
import { createHash } from "node:crypto";
import { ScanRecord } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import { withTransaction } from "@/lib/db/transaction";
import { IdempotencyConflictError, NotFoundError } from "@/lib/domain/errors";
import { Branch } from "@/models/core";
import { assertActiveAssignedBranchAccess, assertBranchAccess } from "@/lib/auth/scope";

export interface DeviceContext { deviceId?: string; userAgent?: string; }
export interface ScanContext extends DeviceContext {
  actor: ActorContext; idempotencyKey: string; entityType: "shipment" | "bag" | "manifest" | "delivery_run" | "load_intimation" | "household_goods" | "third_party_consent" | "eway_bill";
  entityId: string; action: string; branchId: string; payload: unknown;
}
export interface IdempotentResult<T> { data: T; duplicate: boolean; }
export interface IdempotentScanOptions { session?: ClientSession }

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== undefined) output[key] = canonical(item);
    }
    return output;
  }
  return value;
}

/** Stable SHA-256 fingerprint; object key order does not change idempotent meaning. */
export function payloadHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonical(value) ?? null)).digest("hex");
}

async function existingResult<T>(key: string, context: ScanContext, requestHash: string, session?: ClientSession): Promise<IdempotentResult<T> | null> {
  const query = ScanRecord.findOne({ idempotencyKey: key });
  if (session) query.session(session);
  const existing = await query.lean();
  if (!existing) return null;
  if (existing.entityType !== context.entityType || String(existing.entityId) !== context.entityId || existing.action !== context.action || String(existing.actor) !== context.actor.userId || String(existing.branch) !== context.branchId) {
    throw new IdempotencyConflictError("This idempotency key was already used for a different operation");
  }
  if (existing.requestHash !== requestHash) throw new IdempotencyConflictError("This idempotency key was already used with a different payload");
  return { data: (existing.response ?? {}) as T, duplicate: true };
}

async function storeResult<T extends Record<string, unknown>>(context: ScanContext, requestHash: string, data: T, session: ClientSession) {
  await ScanRecord.create([{
    idempotencyKey: context.idempotencyKey, requestHash, entityType: context.entityType, entityId: context.entityId,
    action: context.action, actor: context.actor.userId, branch: context.branchId, requestId: context.actor.requestId,
    deviceId: context.deviceId || "unknown", userAgent: context.userAgent?.slice(0, 500), result: "success", response: data,
  }], { session });
}

export async function idempotentScan<T extends Record<string, unknown>>(context: ScanContext, work: (session: ClientSession) => Promise<T>, options: IdempotentScanOptions = {}): Promise<IdempotentResult<T>> {
  const branch = await Branch.findById(context.branchId).lean();
  if (!branch) throw new NotFoundError("Operation branch");
  if (context.actor.role === "delivery_rider") assertActiveAssignedBranchAccess(context.actor, branch);
  else assertBranchAccess(context.actor, branch);
  const requestHash = payloadHash(context.payload);

  // A caller-owned transaction is used by atomic composite workflows such as
  // bulk manifest receipt. The caller must retry the whole transaction on a
  // duplicate-key race; no nested or independent transaction is started here.
  if (options.session) {
    const existing = await existingResult<T>(context.idempotencyKey, context, requestHash, options.session);
    if (existing) return existing;
    const data = await work(options.session);
    await storeResult(context, requestHash, data, options.session);
    return { data, duplicate: false };
  }

  const existing = await existingResult<T>(context.idempotencyKey, context, requestHash);
  if (existing) return existing;
  try {
    return await withTransaction(async (session) => {
      // Re-check inside the transaction to narrow the retry race.
      const raced = await existingResult<T>(context.idempotencyKey, context, requestHash, session);
      if (raced) return raced;
      const data = await work(session);
      await storeResult(context, requestHash, data, session);
      return { data, duplicate: false };
    });
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      const raced = await existingResult<T>(context.idempotencyKey, context, requestHash);
      if (raced) return raced;
    }
    throw error;
  }
}
