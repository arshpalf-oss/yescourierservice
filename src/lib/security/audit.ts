import type { ClientSession } from "mongoose";
import { AdminAuditLog } from "@/models/admin";
import type { ActorContext } from "@/types/domain";
import { createNotifications, safeEntityUrl } from "@/lib/domain/notification-service";

const SENSITIVE_KEY = /(password|token|secret|session|authorization|otp)/i;
export function redactSensitive<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item)) as T;
  if (value && typeof value === "object") {
    if (value instanceof Date) return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? "[redacted]" : redactSensitive(item)])) as T;
  }
  return value;
}

export async function auditLog(actor: ActorContext, input: {
  action: string; entityType: string; entityId?: string; oldValue?: unknown; newValue?: unknown;
  reason?: string; branchId?: string; regionId?: string; ip?: string; userAgent?: string;
}, session?: ClientSession) {
  const [record] = await AdminAuditLog.create([{
    actor: { id: actor.userId, name: actor.name, role: actor.role }, branch: input.branchId ?? actor.activeBranchId ?? actor.branchIds[0], region: input.regionId ?? actor.regionIds[0],
    action: input.action, entityType: input.entityType, entityId: input.entityId,
    oldValue: redactSensitive(input.oldValue), newValue: redactSensitive(input.newValue), reason: input.reason,
    correlationId: actor.requestId, ip: input.ip, userAgent: input.userAgent,
  }], session ? { session } : undefined);
  return record;
}

export async function notify(input: {
  recipientUser?: string; recipientRole?: string; branchId?: string; regionId?: string;
  type: string; title: string; body: string; severity?: "low" | "medium" | "high" | "critical";
  entityType?: string; entityId?: string; entityUrl?: string; dedupeKey?: string;
}, session?: ClientSession) {
  // Durable in-app delivery only. External push/SMS providers are deliberately optional.
  return createNotifications({ ...input, entityUrl: safeEntityUrl(input.entityUrl) }, session);
}
