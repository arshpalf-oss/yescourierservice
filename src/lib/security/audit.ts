import type { ClientSession } from "mongoose";
import { AdminAuditLog, NotificationEvent } from "@/models/admin";
import type { ActorContext } from "@/types/domain";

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
    actor: { id: actor.userId, name: actor.name, role: actor.role }, branch: actor.branchIds[0], region: actor.regionIds[0],
    action: input.action, entityType: input.entityType, entityId: input.entityId,
    oldValue: redactSensitive(input.oldValue), newValue: redactSensitive(input.newValue), reason: input.reason,
    correlationId: actor.requestId, ip: input.ip, userAgent: input.userAgent,
  }], session ? { session } : undefined);
  return record;
}

export async function notify(input: {
  recipientUser?: string; branchId?: string; type: string; title: string; body: string; entityType?: string; entityId?: string;
}, session?: ClientSession) {
  // Prototype NotificationProvider: durable in-app event only. No external service is required.
  const [record] = await NotificationEvent.create([{
    recipientUser: input.recipientUser, branch: input.branchId, type: input.type, title: input.title,
    body: input.body.slice(0, 1000), entityType: input.entityType, entityId: input.entityId,
  }], session ? { session } : undefined);
  return record;
}
