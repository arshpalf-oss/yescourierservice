import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

const mocks = vi.hoisted(() => ({
  booking: vi.fn(), bag: vi.fn(), manifest: vi.fn(), deliveryRun: vi.fn(),
}));
vi.mock("@/lib/domain/booking", () => ({ createBooking: mocks.booking }));
vi.mock("@/lib/domain/bags", () => ({ createBag: mocks.bag, listBags: vi.fn() }));
vi.mock("@/lib/domain/manifests", () => ({ createManifest: mocks.manifest }));
vi.mock("@/lib/domain/delivery", () => ({ createDeliveryRun: mocks.deliveryRun }));
vi.mock("@/lib/domain/operations-query", () => ({ listBags: vi.fn(), listManifests: vi.fn(), listDeliveryRuns: vi.fn() }));
vi.mock("@/lib/security/http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/security/http")>()),
  apiRoute: (handler: unknown) => handler,
  parseBody: vi.fn(async () => ({})),
}));

import { POST as createBookingRoute } from "@/app/api/v1/bookings/route";
import { POST as createBagRoute } from "@/app/api/v1/bags/route";
import { POST as createManifestRoute } from "@/app/api/v1/manifests/route";
import { POST as createDeliveryRunRoute } from "@/app/api/v1/delivery-runs/route";

const request = () => new NextRequest("https://ycs.test/api/v1/creation", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
const context = { actor: { userId: "64b000000000000000000001" } as ActorContext, requestId: "request-12345", routeContext: {} };
type Route = (request: NextRequest, context: unknown) => Promise<NextResponse>;

async function expectEnvelope(route: Route, mock: ReturnType<typeof vi.fn>, key: string, data: Record<string, unknown>) {
  mock.mockResolvedValueOnce({ data, duplicate: false });
  const created = await route(request(), context);
  expect(created.status).toBe(201);
  expect(await created.json()).toEqual({ success: true, [key]: data, duplicate: false });

  mock.mockResolvedValueOnce({ data, duplicate: true });
  const replay = await route(request(), context);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ success: true, [key]: data, duplicate: true });
}

describe("operational creation route envelopes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("preserves the booking form's shipment key", async () => {
    await expectEnvelope(createBookingRoute as Route, mocks.booking, "shipment", { _id: "64b000000000000000000002", awbNumber: "YCS-2" });
  });

  it("preserves the bag form's bag key", async () => {
    await expectEnvelope(createBagRoute as Route, mocks.bag, "bag", { _id: "64b000000000000000000003", code: "BAG-3" });
  });

  it("preserves the manifest form's manifest key", async () => {
    await expectEnvelope(createManifestRoute as Route, mocks.manifest, "manifest", { _id: "64b000000000000000000004", manifestNumber: "MAN-4" });
  });

  it("preserves the delivery form's result key", async () => {
    await expectEnvelope(createDeliveryRunRoute as Route, mocks.deliveryRun, "result", { run: { _id: "64b000000000000000000005" }, items: [] });
  });
});
