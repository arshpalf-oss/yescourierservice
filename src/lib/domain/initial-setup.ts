import { createHash, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { Role, SystemSetting, User } from "@/models/core";
import { connectDB } from "@/lib/db/connect";
import { withTransaction } from "@/lib/db/transaction";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/permissions";
import { auditLog } from "@/lib/security/audit";
import { ConflictError, DomainError } from "@/lib/domain/errors";
import type { initialSetupSchema } from "@/lib/validation/schemas";
import { ROLES, ROLE_LABELS, type ActorContext } from "@/types/domain";
import { assertSessionSecretConfigured, isSessionSecretConfigured } from "@/lib/auth/session";

export const INITIAL_SETUP_MARKER_KEY = "system.initial-admin-setup";

type InitialSetupInput = z.infer<typeof initialSetupSchema>;
export interface InitialSetupContext { requestId: string; ip: string; userAgent?: string }

export function isInitialSetupSecretConfigured(): boolean {
  const secret = process.env.SETUP_SECRET;
  return Boolean(secret && secret.length >= 32);
}

function assertSetupSecret(supplied: string): void {
  const expected = process.env.SETUP_SECRET;
  if (!expected || expected.length < 32) {
    throw new DomainError("Initial setup is unavailable until SETUP_SECRET is configured with at least 32 characters", 503, "SETUP_NOT_CONFIGURED");
  }
  const expectedDigest = createHash("sha256").update(expected).digest();
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  if (!timingSafeEqual(expectedDigest, suppliedDigest)) {
    throw new DomainError("The setup secret is invalid", 403, "INVALID_SETUP_SECRET");
  }
}

function setupCompletedError(): ConflictError {
  return new ConflictError("Initial setup has already been completed. Sign in or contact an existing administrator.");
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

async function initializeDefaultRoles(session: ClientSession): Promise<void> {
  await Role.bulkWrite(ROLES.map((key) => ({
    updateOne: {
      filter: { key },
      update: { $setOnInsert: {
        key,
        name: ROLE_LABELS[key],
        description: `Default ${ROLE_LABELS[key]} permissions`,
        permissions: DEFAULT_ROLE_PERMISSIONS[key],
        active: true,
        system: true,
      } },
      upsert: true,
    },
  })), { session });
}

export async function getInitialSetupStatus(): Promise<{ required: boolean; configured: boolean; sessionConfigured: boolean }> {
  await connectDB();
  const [marker, administrator] = await Promise.all([
    SystemSetting.exists({ key: INITIAL_SETUP_MARKER_KEY }),
    User.exists({ role: "super_admin" }),
  ]);
  return {
    required: !marker && !administrator,
    configured: isInitialSetupSecretConfigured(),
    sessionConfigured: isSessionSecretConfigured(),
  };
}

export async function completeInitialSetup(
  input: InitialSetupInput,
  context: InitialSetupContext,
): Promise<{ id: string; name: string; email: string; role: "super_admin" }> {
  assertSetupSecret(input.setupSecret);
  assertSessionSecretConfigured();
  const passwordHash = await bcrypt.hash(input.password, 12);

  return withTransaction(async (session) => {
    const [marker, administrator] = await Promise.all([
      SystemSetting.exists({ key: INITIAL_SETUP_MARKER_KEY }).session(session),
      User.exists({ role: "super_admin" }).session(session),
    ]);
    if (marker || administrator) throw setupCompletedError();

    // The unique SystemSetting key is a transactional setup claim, so concurrent
    // requests cannot both pass. Later failures roll back marker and administrator.
    try {
      await SystemSetting.create([{
        key: INITIAL_SETUP_MARKER_KEY,
        category: "system",
        value: { completedAt: new Date() },
        description: "One-time initial administrator setup; committed atomically with the administrator",
      }], { session });
    } catch (error) {
      if (isDuplicateKey(error)) throw setupCompletedError();
      throw error;
    }

    const emailOwner = await User.exists({ email: input.email }).session(session);
    if (emailOwner) throw new ConflictError("An account with this email already exists. Sign in or use a different email.");

    await initializeDefaultRoles(session);
    const [user] = await User.create([{
      name: input.name,
      email: input.email,
      passwordHash,
      role: "super_admin",
      active: true,
      tokenVersion: 0,
      branchIds: [],
      regionIds: [],
    }], { session });
    if (!user) throw new ConflictError("The initial administrator could not be created");

    const actor: ActorContext = {
      userId: String(user._id), name: user.name, email: user.email, role: "super_admin",
      branchIds: [], regionIds: [], permissions: ["*"], requestId: context.requestId,
    };
    await auditLog(actor, {
      action: "auth.initial_setup",
      entityType: "User",
      entityId: String(user._id),
      newValue: { name: user.name, email: user.email, role: "super_admin", active: true },
      reason: "One-time browser setup",
      ip: context.ip,
      userAgent: context.userAgent,
    }, session);

    return { id: String(user._id), name: user.name, email: user.email, role: "super_admin" };
  });
}
