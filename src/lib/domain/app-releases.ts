import { createHash } from "node:crypto";
import type { ClientSession } from "mongoose";
import { AppReleaseVersion } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema, appReleaseSchema, appReleaseStatusSchema, appVersionQuerySchema } from "@/lib/validation/schemas";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";
import { payloadHash } from "@/lib/domain/idempotency";

type Loose = Record<string, any>;
type ReleaseInput = z.infer<typeof appReleaseSchema>;
type VersionQuery = z.infer<typeof appVersionQuerySchema>;

function parsedVersion(value: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (!match) throw new ValidationError(`Invalid semantic version: ${value}`);
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4]?.split(".") ?? [] };
}

/** Semantic-version precedence; build metadata is intentionally ignored. */
export function compareSemver(left: string, right: string): number {
  const a = parsedVersion(left); const b = parsedVersion(right);
  for (let index = 0; index < 3; index += 1) if (a.core[index] !== b.core[index]) return Number(a.core[index]) > Number(b.core[index]) ? 1 : -1;
  if (!a.prerelease.length && !b.prerelease.length) return 0;
  if (!a.prerelease.length) return 1;
  if (!b.prerelease.length) return -1;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index += 1) {
    const leftPart = a.prerelease[index]; const rightPart = b.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart); const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) return Number(leftPart) > Number(rightPart) ? 1 : -1;
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftPart > rightPart ? 1 : -1;
  }
  return 0;
}

function rolloutBucket(release: Loose, rolloutId: string): number {
  const digest = createHash("sha256").update(`${rolloutId}:${String(release._id)}:${release.version}`).digest("hex");
  return Number.parseInt(digest.slice(0, 8), 16) / 0xffffffff * 100;
}

function releaseDto(record: Loose) {
  return { version: record.version, buildNumber: record.buildNumber, channel: record.channel, minimumVersion: record.minimumVersion,
    releaseNotes: record.releaseNotes, downloadUrl: record.downloadUrl || null, forced: Boolean(record.forced), rolloutPercentage: record.rolloutPercentage, publishedAt: record.publishedAt };
}

export function selectEligibleAppRelease(records: Loose[], rolloutId?: string): Loose | null {
  return records.filter((record) => record.rolloutPercentage >= 100 || Boolean(rolloutId && rolloutBucket(record, rolloutId) < record.rolloutPercentage))
    .sort((left, right) => compareSemver(String(right.version), String(left.version)) || Number(right.buildNumber) - Number(left.buildNumber) || new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime())[0] ?? null;
}

export async function checkAppVersion(input: VersionQuery) {
  // Semantic precedence cannot be applied after a build-number limit: a higher
  // version may have a lower build number. Read only the required metadata for
  // every active, published candidate in this channel, then select in memory.
  const records = await AppReleaseVersion.find({ active: true, channel: input.channel, publishedAt: { $lte: new Date() } })
    .select("version buildNumber channel minimumVersion releaseNotes downloadUrl forced rolloutPercentage publishedAt").lean() as Loose[];
  const latest = selectEligibleAppRelease(records, input.rolloutId);
  if (!latest) return { updateAvailable: false, forced: false, minimumRequired: false, latest: null, releaseType: "metadata-only", nativeUpdatePerformed: false,
    message: "No eligible active release metadata was found for this channel and rollout. This is not a guarantee that no newer release exists." };
  const versionComparison = compareSemver(latest.version, input.currentVersion);
  const updateAvailable = versionComparison > 0 || Boolean(versionComparison === 0 && input.buildNumber !== undefined && latest.buildNumber > input.buildNumber);
  const minimumRequired = compareSemver(input.currentVersion, latest.minimumVersion) < 0;
  const forced = updateAvailable && (minimumRequired || Boolean(latest.forced));
  return { updateAvailable, forced, minimumRequired, latest: releaseDto(latest), releaseType: "metadata-only", nativeUpdatePerformed: false,
    message: updateAvailable ? "Release metadata is available. The client must obtain user approval and use the relevant web or native distribution mechanism; this API does not install anything." : "The current version is not older than the eligible release metadata. Staged rollouts and unpublished releases may still exist." };
}

async function replayRelease(key: string | undefined, hash: string, actor: ActorContext, session?: ClientSession) {
  if (!key) return null;
  const query = AppReleaseVersion.findOne({ idempotencyKey: key });
  if (session) query.session(session);
  const existing = await query.lean() as Loose | null;
  if (!existing) return null;
  if (String(existing.createdBy) !== actor.userId || existing.idempotencyRequestHash !== hash) throw new ConflictError("Idempotency key replay does not match the original release request");
  return existing;
}

export async function createAppRelease(input: ReleaseInput, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.releaseManage);
  if (compareSemver(input.minimumVersion, input.version) > 0) throw new ValidationError("Minimum supported version cannot be newer than the release version");
  const hash = payloadHash(input);
  const existing = await replayRelease(input.idempotencyKey, hash, actor);
  if (existing) return { record: existing, duplicate: true };
  try {
    return await withTransaction(async (session) => {
      const raced = await replayRelease(input.idempotencyKey, hash, actor, session);
      if (raced) return { record: raced, duplicate: true };
      const data = { version: input.version, buildNumber: input.buildNumber, channel: input.channel, minimumVersion: input.minimumVersion,
        releaseNotes: input.releaseNotes, downloadUrl: input.downloadUrl || undefined, active: input.active, forced: input.forced, rolloutPercentage: input.rolloutPercentage,
        publishedAt: input.publishedAt ? new Date(input.publishedAt) : new Date(), createdBy: actor.userId,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey, idempotencyRequestHash: hash } : {}) };
      const [record] = await AppReleaseVersion.create([data], { session });
      if (!record) throw new ConflictError("App release could not be created");
      await auditLog(actor, { action: "app_release.published", entityType: "AppReleaseVersion", entityId: String(record._id), newValue: data, reason: input.reason }, session);
      return { record, duplicate: false };
    });
  } catch (error: unknown) {
    if (input.idempotencyKey && typeof error === "object" && error && "code" in error && error.code === 11000) {
      const raced = await replayRelease(input.idempotencyKey, hash, actor);
      if (raced) return { record: raced, duplicate: true };
    }
    if (typeof error === "object" && error && "code" in error && error.code === 11000) throw new ConflictError("That release version or idempotency key already exists");
    throw error;
  }
}

export async function listAppReleases(actor: ActorContext, input: z.infer<typeof adminListSchema>) {
  assertPermission(actor, PERMISSIONS.releaseManage);
  const filter: Loose = {};
  if (input.status === "active") filter.active = true;
  if (input.status === "inactive") filter.active = false;
  if (input.q) { const pattern = new RegExp(input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); filter.$or = [{ version: pattern }, { releaseNotes: pattern }]; }
  const [records, total] = await Promise.all([
    AppReleaseVersion.find(filter).populate("createdBy", "name").sort({ publishedAt: -1, buildNumber: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    AppReleaseVersion.countDocuments(filter),
  ]);
  return { records, total, page: input.page, pages: Math.ceil(total / input.limit) };
}

export async function setAppReleaseStatus(id: string, input: z.infer<typeof appReleaseStatusSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.releaseManage);
  return withTransaction(async (session) => {
    const record = await AppReleaseVersion.findById(id).session(session);
    if (!record) throw new NotFoundError("App release");
    const active = input.status === "active";
    if (record.active === active) return record;
    const updated = await AppReleaseVersion.findOneAndUpdate({ _id: id, active: record.active }, { $set: { active } }, { new: true, session });
    if (!updated) throw new ConflictError("App release changed concurrently");
    await auditLog(actor, { action: active ? "app_release.activated" : "app_release.deactivated", entityType: "AppReleaseVersion", entityId: id,
      oldValue: { active: record.active }, newValue: { active }, reason: input.reason }, session);
    return updated;
  });
}
