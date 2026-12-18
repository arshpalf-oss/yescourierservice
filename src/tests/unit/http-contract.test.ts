import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { DomainError } from "@/lib/domain/errors";
import { apiJson, publicApiRoute } from "@/lib/security/http";

describe("public HTTP contract", () => {
  it("sets request and no-store headers on success", async () => {
    const route = publicApiRoute(async () => apiJson({ ok: true }));
    const response = await route(new NextRequest("https://ycs.test/api/v1/public/test", { headers: { "x-request-id": "request-12345" } }), {});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("request-12345");
  });

  it("sets the same headers on a domain error without exposing internals", async () => {
    const route = publicApiRoute(async () => { throw new DomainError("Invalid request", 400, "BAD_REQUEST"); });
    const response = await route(new NextRequest("https://ycs.test/api/v1/public/test"), {});
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toMatch(/^[a-f0-9-]{36}$/);
    expect(await response.json()).toEqual({ error: { code: "BAD_REQUEST", message: "Invalid request" } });
  });

  it("rejects an untrusted browser origin", async () => {
    const route = publicApiRoute(async () => apiJson({ ok: true }));
    const response = await route(new NextRequest("https://ycs.test/api/v1/public/test", { headers: { origin: "https://untrusted.test" } }), {});
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_ORIGIN" } });
  });
});
