import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { DomainError } from "@/lib/domain/errors";
import { apiCreation, apiJson, apiMutation, publicApiRoute } from "@/lib/security/http";

describe("mutation and creation replay contract", () => {
  it("returns 201 for a new register record and 200 for its verified replay", async () => {
    const record = { _id: "64b000000000000000000001", reference: "YCS-1" };
    const created = await apiCreation({ record, duplicate: false }, "request-12345").json();
    const createdResponse = apiCreation({ record, duplicate: false }, "request-12345");
    const replayResponse = apiCreation({ record, duplicate: true }, "request-12345");
    expect(createdResponse.status).toBe(201);
    expect(replayResponse.status).toBe(200);
    expect(created).toEqual({ success: true, record, duplicate: false });
    expect(await replayResponse.json()).toEqual({ success: true, record, duplicate: true });
  });

  it("preserves named creation payloads and flattens established scan data", async () => {
    const shipment = { _id: "64b000000000000000000002", awbNumber: "YCS-2" };
    const created = apiCreation({ data: shipment, duplicate: false }, "request-12345", "shipment");
    const replay = apiCreation({ data: shipment, duplicate: true }, "request-12345", "shipment");
    expect(created.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await created.json()).toEqual({ success: true, shipment, duplicate: false });
    expect(await replay.json()).toEqual({ success: true, shipment, duplicate: true });

    const scan = apiMutation({ data: { message: "Recorded", awbNumber: "YCS-2" }, duplicate: true }, 200, "request-12345");
    expect(await scan.json()).toEqual({ success: true, message: "Recorded", awbNumber: "YCS-2", duplicate: true });
  });
});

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
