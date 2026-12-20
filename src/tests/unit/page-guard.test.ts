import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ redirect: vi.fn(), getSessionUser: vi.fn(), actorFromUser: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: mocks.getSessionUser, actorFromUser: mocks.actorFromUser }));

import { requirePageActor } from "@/lib/auth/page";

describe("admin server-component page guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.redirect.mockImplementation((path: string) => { throw new Error(`NEXT_REDIRECT:${path}`); });
  });

  it("redirects signed-out page rendering without calling the API actor guard", async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    await expect(requirePageActor("request-page")).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(mocks.redirect).toHaveBeenCalledWith("/admin/login");
    expect(mocks.actorFromUser).not.toHaveBeenCalled();
  });

  it("keeps riders out of admin pages", async () => {
    mocks.getSessionUser.mockResolvedValue({ role: "delivery_rider" });
    await expect(requirePageActor("request-page")).rejects.toThrow("NEXT_REDIRECT:/rider/dashboard");
    expect(mocks.actorFromUser).not.toHaveBeenCalled();
  });

  it("resolves staff actors through the request-cached session user", async () => {
    const user = { _id: "64b000000000000000000001", role: "super_admin" };
    const actor = { userId: String(user._id), role: user.role };
    mocks.getSessionUser.mockResolvedValue(user);
    mocks.actorFromUser.mockResolvedValue(actor);
    await expect(requirePageActor("request-page")).resolves.toBe(actor);
    expect(mocks.actorFromUser).toHaveBeenCalledWith(user, "request-page");
  });
});
