import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

type MockQuery<T> = Promise<T> & { session(): MockQuery<T> };
function query<T>(value: T): MockQuery<T> {
  const result = Promise.resolve(value) as MockQuery<T>;
  result.session = () => result;
  return result;
}

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  withTransaction: vi.fn(),
  hash: vi.fn(),
  roleBulkWrite: vi.fn(),
  settingExists: vi.fn(),
  settingCreate: vi.fn(),
  userExists: vi.fn(),
  userCreate: vi.fn(),
  auditLog: vi.fn(),
  session: { id: "setup-session" },
}));

vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/lib/db/connect", () => ({ connectDB: mocks.connectDB }));
vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/models/core", () => ({
  Role: { bulkWrite: mocks.roleBulkWrite },
  SystemSetting: { exists: mocks.settingExists, create: mocks.settingCreate },
  User: { exists: mocks.userExists, create: mocks.userCreate },
}));
vi.mock("@/lib/security/audit", () => ({ auditLog: mocks.auditLog }));

import { completeInitialSetup, getInitialSetupStatus, INITIAL_SETUP_MARKER_KEY } from "@/lib/domain/initial-setup";
import { initialSetupSchema } from "@/lib/validation/schemas";
import { ROLES } from "@/types/domain";

const originalSetupSecret = process.env.SETUP_SECRET;
const originalSessionSecret = process.env.SESSION_SECRET;
const secret = "0123456789abcdef0123456789abcdef";
const sessionSecret = "abcdef0123456789abcdef0123456789";
const input = {
  setupSecret: secret,
  name: "Asha Administrator",
  email: "admin@ycs.test",
  password: "CourierPass123",
  confirmPassword: "CourierPass123",
};
const context = { requestId: "request-setup-1", ip: "127.0.0.1", userAgent: "vitest" };
const user = { _id: "64b000000000000000000099", name: input.name, email: input.email, role: "super_admin", active: true };

afterAll(() => {
  if (originalSetupSecret === undefined) delete process.env.SETUP_SECRET;
  else process.env.SETUP_SECRET = originalSetupSecret;
  if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSessionSecret;
});

describe("one-time initial staff setup", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.SETUP_SECRET = secret;
    process.env.SESSION_SECRET = sessionSecret;
    mocks.connectDB.mockResolvedValue({});
    mocks.withTransaction.mockImplementation(async (work: (session: unknown) => Promise<unknown>) => work(mocks.session));
    mocks.hash.mockResolvedValue("bcrypt-password-hash");
    mocks.roleBulkWrite.mockResolvedValue({});
    mocks.settingExists.mockReturnValue(query(null));
    mocks.settingCreate.mockResolvedValue([{ key: INITIAL_SETUP_MARKER_KEY }]);
    mocks.userExists.mockReturnValue(query(null));
    mocks.userCreate.mockResolvedValue([user]);
    mocks.auditLog.mockResolvedValue({});
  });

  it("validates matching strong passwords and normalizes the administrator email", () => {
    expect(initialSetupSchema.parse({ ...input, email: " ADMIN@YCS.TEST " }).email).toBe("admin@ycs.test");
    expect(initialSetupSchema.safeParse({ ...input, confirmPassword: "DifferentPass123" }).success).toBe(false);
    expect(initialSetupSchema.safeParse({ ...input, password: "onlyletters", confirmPassword: "onlyletters" }).success).toBe(false);
  });

  it("reports setup as required only when neither a marker nor an administrator exists", async () => {
    await expect(getInitialSetupStatus()).resolves.toEqual({ required: true, configured: true, sessionConfigured: true });
    expect(mocks.connectDB).toHaveBeenCalledOnce();

    mocks.userExists.mockReturnValue(query({ _id: user._id }));
    await expect(getInitialSetupStatus()).resolves.toEqual({ required: false, configured: true, sessionConfigured: true });
  });

  it("creates a safe Super Admin, default roles, a completion marker, and an audit record", async () => {
    await expect(completeInitialSetup(input, context)).resolves.toEqual({
      id: user._id,
      name: user.name,
      email: user.email,
      role: "super_admin",
    });

    expect(mocks.hash).toHaveBeenCalledWith(input.password, 12);
    expect(mocks.settingCreate).toHaveBeenCalledWith([
      expect.objectContaining({ key: INITIAL_SETUP_MARKER_KEY, category: "system" }),
    ], { session: mocks.session });
    expect(mocks.roleBulkWrite.mock.calls[0]?.[0]).toHaveLength(ROLES.length);
    expect(mocks.userCreate).toHaveBeenCalledWith([expect.objectContaining({
      name: input.name,
      email: input.email,
      passwordHash: "bcrypt-password-hash",
      role: "super_admin",
      active: true,
      branchIds: [],
      regionIds: [],
    })], { session: mocks.session });
    expect(mocks.auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: user._id, role: "super_admin", permissions: ["*"] }),
      expect.objectContaining({ action: "auth.initial_setup", entityType: "User", entityId: user._id }),
      mocks.session,
    );
    expect(JSON.stringify(mocks.userCreate.mock.calls)).not.toContain(input.password);
    expect(JSON.stringify(mocks.userCreate.mock.calls)).not.toContain(secret);
    expect(JSON.stringify(mocks.auditLog.mock.calls)).not.toContain(input.password);
    expect(JSON.stringify(mocks.auditLog.mock.calls)).not.toContain(secret);
  });

  it("rejects an invalid secret before hashing or opening a transaction", async () => {
    await expect(completeInitialSetup({ ...input, setupSecret: "f".repeat(32) }, context)).rejects.toMatchObject({
      status: 403,
      code: "INVALID_SETUP_SECRET",
    });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("reports missing server setup configuration explicitly", async () => {
    delete process.env.SETUP_SECRET;
    await expect(completeInitialSetup(input, context)).rejects.toMatchObject({
      status: 503,
      code: "SETUP_NOT_CONFIGURED",
    });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("requires session configuration before hashing or creating the administrator", async () => {
    delete process.env.SESSION_SECRET;
    await expect(getInitialSetupStatus()).resolves.toEqual({ required: true, configured: true, sessionConfigured: false });
    await expect(completeInitialSetup(input, context)).rejects.toMatchObject({
      status: 503,
      code: "SESSION_NOT_CONFIGURED",
    });
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("locks setup when a completion marker already exists", async () => {
    mocks.settingExists.mockReturnValue(query({ _id: "existing-marker" }));
    await expect(completeInitialSetup(input, context)).rejects.toMatchObject({ status: 409 });
    expect(mocks.settingCreate).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("turns a concurrent completion-marker insert into a one-time setup conflict", async () => {
    mocks.settingCreate.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: 11000 }));
    await expect(completeInitialSetup(input, context)).rejects.toMatchObject({ status: 409 });
    expect(mocks.roleBulkWrite).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("does not overwrite an existing account with the same email", async () => {
    mocks.userExists.mockImplementation((filter: { role?: string; email?: string }) => query(filter.email ? { _id: "existing-user" } : null));
    await expect(completeInitialSetup(input, context)).rejects.toThrow(/email already exists/i);
    expect(mocks.roleBulkWrite).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });
});
