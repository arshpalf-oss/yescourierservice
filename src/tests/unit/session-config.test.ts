import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { jwtVerify } from "jose";
import { createSessionToken, isSessionSecretConfigured } from "@/lib/auth/session";

const originalSessionSecret = process.env.SESSION_SECRET;
const secret = "abcdef0123456789abcdef0123456789";
const user = { _id: "64b000000000000000000099", role: "super_admin", tokenVersion: 0 };

afterAll(() => {
  if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSessionSecret;
});

describe("session configuration", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = secret;
  });

  it("returns an actionable configuration error instead of a generic signing failure", async () => {
    delete process.env.SESSION_SECRET;
    expect(isSessionSecretConfigured()).toBe(false);
    await expect(createSessionToken(user as never)).rejects.toMatchObject({
      status: 503,
      code: "SESSION_NOT_CONFIGURED",
      message: "SESSION_SECRET must be configured with at least 32 characters",
    });
  });

  it("creates a verifiable session when the secret is configured", async () => {
    expect(isSessionSecretConfigured()).toBe(true);
    const token = await createSessionToken(user as never);
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "ycs-operations",
      audience: "ycs-web",
    });
    expect(payload).toMatchObject({ sub: user._id, tv: 0, role: "super_admin" });
  });
});
