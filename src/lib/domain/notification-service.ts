import { Types, type ClientSession, type PipelineStage } from "mongoose";
import { NotificationEvent, type INotificationEvent } from "@/models/admin";
import type { ActorContext } from "@/types/domain";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { authorizedScopeBranchIds } from "@/lib/domain/queries";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";

export interface NotificationInput {
  recipientUser?: string;
  recipientRole?: string;
  branchId?: string;
  regionId?: string;
  type: string;
  title: string;
  body: string;
  severity?: "low" | "medium" | "high" | "critical";
  entityType?: string;
  entityId?: string;
  entityUrl?: string;
  dedupeKey?: string;
}

export interface NotificationListInput {
  read?: "all" | "unread" | "read";
  type?: string;
  severity?: "low" | "medium" | "high" | "critical";
  q?: string;
  page?: number;
  limit?: number;
}

const GLOBAL_ROLES = new Set(["super_admin", "national_operations"]);
const objectId = (value: string) => new Types.ObjectId(value);
const clean = (value: string, max: number) => value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function safeEntityUrl(value?: string): string | undefined {
  if (!value) return undefined;
  // Only same-application links are accepted; never render a javascript/data URL.
  return /^\/(admin|rider|track)(\/|\?|$)/.test(value) && !value.includes("..") ? value.slice(0, 500) : undefined;
}

export async function createNotifications(input: NotificationInput, session?: ClientSession) {
  if (!input.type.trim() || !input.title.trim() || !input.body.trim()) throw new ValidationError("Notification type, title and body are required");
  if (input.recipientUser && !/^[a-f\d]{24}$/i.test(input.recipientUser)) throw new ValidationError("Invalid notification recipient");
  if (input.branchId && !/^[a-f\d]{24}$/i.test(input.branchId)) throw new ValidationError("Invalid notification branch");
  if (input.regionId && !/^[a-f\d]{24}$/i.test(input.regionId)) throw new ValidationError("Invalid notification region");
  if (input.entityId && !/^[a-f\d]{24}$/i.test(input.entityId)) throw new ValidationError("Invalid notification entity");
  const dedupeKey = input.dedupeKey ? clean(input.dedupeKey, 160) : undefined;
  if (dedupeKey) {
    const existing = await NotificationEvent.findOne({ dedupeKey }).session(session ?? null).lean();
    if (existing) return existing;
  }
  const document = {
    ...(input.recipientUser ? { recipientUser: objectId(input.recipientUser) } : {}),
    ...(input.recipientRole ? { recipientRole: input.recipientRole } : {}),
    ...(input.branchId ? { branch: objectId(input.branchId) } : {}),
    ...(input.regionId ? { region: objectId(input.regionId) } : {}),
    type: clean(input.type, 100), severity: input.severity ?? "medium",
    title: clean(input.title, 180), body: clean(input.body, 1000),
    ...(input.entityType ? { entityType: clean(input.entityType, 80) } : {}),
    ...(input.entityId ? { entityId: objectId(input.entityId) } : {}),
    ...(safeEntityUrl(input.entityUrl) ? { entityUrl: safeEntityUrl(input.entityUrl) } : {}),
    ...(dedupeKey ? { dedupeKey } : {}), readReceipts: [],
  };
  // Capture this before the write: a duplicate-key error aborts a Mongo
  // transaction, and inTransaction() may be false afterwards. Never attempt a
  // reread in that aborted session; the transaction owner must retry instead.
  const transactional = Boolean(session?.inTransaction());
  try {
    const [record] = await NotificationEvent.create([document], session ? { session } : undefined);
    if (!record) throw new ConflictError("Notification could not be created");
    return record;
  } catch (error: unknown) {
    // Standalone writers can reread after the duplicate-key error. A
    // transactional writer must abort and retry its complete unit of work.
    if (!transactional && dedupeKey && typeof error === "object" && error && "code" in error && error.code === 11000) {
      const existing = await NotificationEvent.findOne({ dedupeKey }).session(session ?? null).lean();
      if (existing) return existing;
    }
    throw error;
  }
}

function candidateFilter(actor: ActorContext, ids: string[] | null): Record<string, unknown> {
  if (GLOBAL_ROLES.has(actor.role)) return {};
  const clauses: Record<string, unknown>[] = [
    { recipientUser: objectId(actor.userId) },
    { recipientRole: actor.role },
  ];
  if (ids?.length) clauses.push({ branch: { $in: ids.map(objectId) } });
  if (actor.regionIds.length) clauses.push({ region: { $in: actor.regionIds.map(objectId) } });
  return { $or: clauses };
}

/** Mongo expression enforcing every supplied audience dimension, not just one. */
function visibilityExpression(actor: ActorContext, ids: string[] | null): Record<string, unknown> {
  const absent = (field: string) => ({ $eq: [{ $ifNull: [`$${field}`, null] }, null] });
  const allowed = (field: string, values: unknown[]) => ({ $or: [absent(field), { $in: [`$${field}`, values] }] });
  const conditions: Record<string, unknown>[] = [
    allowed("recipientUser", [objectId(actor.userId)]),
    allowed("recipientRole", [actor.role]),
  ];
  if (!GLOBAL_ROLES.has(actor.role)) {
    conditions.push(allowed("branch", (ids ?? []).map(objectId)));
    conditions.push(allowed("region", actor.regionIds.map(objectId)));
  }
  return { $expr: { $and: conditions } };
}

function readExpression(actor: ActorContext) {
  const userId = objectId(actor.userId);
  return { $or: [
    { $in: [userId, { $ifNull: ["$readReceipts.user", []] }] },
    { $and: [{ $eq: ["$recipientUser", userId] }, { $ne: [{ $ifNull: ["$readAt", null] }, null] }] },
  ] };
}

async function visibilityIds(actor: ActorContext) {
  return authorizedScopeBranchIds(actor);
}

function basePipeline(actor: ActorContext, ids: string[] | null, input: NotificationListInput = {}) {
  const match: Record<string, unknown> = { ...candidateFilter(actor, ids), ...visibilityExpression(actor, ids) };
  if (input.type) match.type = input.type;
  if (input.severity) match.severity = input.severity;
  if (input.q) {
    const expression = new RegExp(escape(input.q.slice(0, 100)), "i");
    match.$and = [...(Array.isArray(match.$and) ? match.$and : []), { $or: [{ title: expression }, { body: expression }, { type: expression }] }];
  }
  return [
    { $match: match },
    { $addFields: { isRead: readExpression(actor) } },
  ] as PipelineStage[];
}

function dto(record: Record<string, any>) {
  const receipt = (record.readReceipts ?? []).find((item: { user?: unknown }) => String(item.user) === String(record.__actorId));
  const readAt = receipt?.readAt ?? (String(record.recipientUser) === String(record.__actorId) ? record.readAt : undefined);
  return {
    _id: String(record._id), type: String(record.type), severity: String(record.severity ?? "medium"),
    title: String(record.title), body: String(record.body), entityType: record.entityType ? String(record.entityType) : undefined,
    entityId: record.entityId ? String(record.entityId) : undefined, entityUrl: safeEntityUrl(record.entityUrl),
    branchId: record.branch ? String(record.branch) : undefined, regionId: record.region ? String(record.region) : undefined,
    recipientRole: record.recipientRole ? String(record.recipientRole) : undefined,
    readAt: readAt ?? null, createdAt: record.createdAt,
  };
}

export async function listNotifications(actor: ActorContext, input: NotificationListInput = {}) {
  assertPermission(actor, PERMISSIONS.notificationsView);
  const ids = await visibilityIds(actor);
  const page = Math.max(1, Math.min(100000, Math.floor(input.page ?? 1)));
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 30)));
  const pipeline = basePipeline(actor, ids, input);
  if (input.read === "read") pipeline.push({ $match: { isRead: true } });
  if (input.read === "unread") pipeline.push({ $match: { isRead: false } });
  const [rows, totalRows, unreadRows] = await Promise.all([
    NotificationEvent.aggregate([
      ...pipeline,
      { $addFields: { __actorId: objectId(actor.userId) } },
      { $sort: { createdAt: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit },
    ]),
    NotificationEvent.aggregate([...pipeline, { $count: "count" }]),
    NotificationEvent.aggregate([...basePipeline(actor, ids, { ...input, read: "all" }), { $match: { isRead: false } }, { $count: "count" }]),
  ]);
  const total = Number(totalRows[0]?.count ?? 0);
  return {
    notifications: (rows as Record<string, any>[]).map(dto),
    total, page, pages: Math.ceil(total / limit), unreadCount: Number(unreadRows[0]?.count ?? 0),
  };
}

export async function unreadNotificationCount(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.notificationsView);
  const ids = await visibilityIds(actor);
  const rows = await NotificationEvent.aggregate([...basePipeline(actor, ids), { $match: { isRead: false } }, { $count: "count" }]);
  return Number(rows[0]?.count ?? 0);
}

async function accessibleNotification(id: string, actor: ActorContext) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new NotFoundError("Notification");
  const ids = await visibilityIds(actor);
  const rows = await NotificationEvent.aggregate([
    { $match: { _id: objectId(id) } },
    ...basePipeline(actor, ids),
    { $limit: 1 },
  ]);
  const record = rows[0] as Record<string, any> | undefined;
  if (!record) throw new NotFoundError("Notification");
  return { record, ids };
}

export async function markNotificationRead(id: string, actor: ActorContext, read = true) {
  assertPermission(actor, PERMISSIONS.notificationsView);
  const { record } = await accessibleNotification(id, actor);
  const userId = objectId(actor.userId);
  const alreadyRead = (record.readReceipts ?? []).some((item: { user?: unknown }) => String(item.user) === actor.userId) ||
    (String(record.recipientUser) === actor.userId && Boolean(record.readAt));
  if (alreadyRead === read) return { id, read, readAt: record.readAt ?? record.readReceipts?.find((item: { user?: unknown }) => String(item.user) === actor.userId)?.readAt ?? null };
  const now = new Date();
  if (read) {
    await NotificationEvent.updateOne({ _id: record._id, "readReceipts.user": { $ne: userId } }, {
      $addToSet: { readReceipts: { user: userId, readAt: now } },
      ...(String(record.recipientUser) === actor.userId ? { $set: { readAt: now } } : {}),
    });
  } else {
    // Unread is a personal filter correction, not deletion of the event or its history.
    await NotificationEvent.updateOne({ _id: record._id }, { $pull: { readReceipts: { user: userId } }, ...(String(record.recipientUser) === actor.userId ? { $unset: { readAt: "" } } : {}) });
  }
  return { id, read, readAt: read ? now : null };
}

export async function markAllNotificationsRead(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.notificationsView);
  const ids = await visibilityIds(actor);
  const rows = await NotificationEvent.aggregate([...basePipeline(actor, ids), { $match: { isRead: false } }, { $project: { _id: 1, recipientUser: 1 } }, { $limit: 500 }]);
  const now = new Date();
  let modified = 0;
  for (const row of rows as Record<string, any>[]) {
    const result = await NotificationEvent.updateOne({ _id: row._id, "readReceipts.user": { $ne: objectId(actor.userId) } }, {
      $addToSet: { readReceipts: { user: objectId(actor.userId), readAt: now } },
      ...(String(row.recipientUser) === actor.userId ? { $set: { readAt: now } } : {}),
    });
    modified += result.modifiedCount;
  }
  return { modified, remaining: Math.max(0, await unreadNotificationCount(actor)) };
}

export async function assertNotificationAccess(id: string, actor: ActorContext) {
  const { record } = await accessibleNotification(id, actor);
  if (!record) throw new ForbiddenError("Notification is outside your assigned scope");
  return record as INotificationEvent;
}
