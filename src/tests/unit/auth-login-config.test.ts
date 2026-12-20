import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ connectDB: vi.fn() }));
vi.mock("@/lib/db/connect", () => ({ connectDB: mocks.connectDB }));

import { POST } from "@/app/api/v1/auth/login/route";

const originalSessionSecret = process.env.SESSION_SECRET;
const secret = "abcdef0123456789abcdef0123456789";

function request(): NextRequest {
  return new NextRequest("https://ycs.test/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "request-login-1" },
    body: JSON.stringify({ email: "admin@ycs.test", password: "CourierPass123" }),
  });
}

afterAll(() => {
  if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSessionSecret;
});

describe("login configuration and error diagnostics", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    delete process.env.SESSION_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a clear 503 before connecting to MongoDB when session configuration is missing", async () => {
    const response = await POST(request(), {});
    expect(response.status).toBe(503);
    expect(response.headers.get("x-request-id")).toBe("request-login-1");
    expect(await response.json()).toEqual({
      error: {
        code: "SESSION_NOT_CONFIGURED",
        message: "SESSION_SECRET must be configured with at least 32 characters",
      },
    });
    expect(mocks.connectDB).not.toHaveBeenCalled();
  });

  it("logs internal details with the request ID without exposing them to the client", async () => {
    process.env.SESSION_SECRET = secret;
    mocks.connectDB.mockRejectedValue(new Error("database test failure"));

    const response = await POST(request(), {});
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "The request could not be completed. Quote the request ID when contacting support.",
      },
    });
    expect(console.error).toHaveBeenCalledWith("Unhandled API error", {
      requestId: "request-login-1",
      name: "Error",
      message: "database test failure",
    });
  });
});
