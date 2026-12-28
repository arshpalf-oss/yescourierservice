import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSession } from "mongoose";

const mocks = vi.hoisted(() => ({ findOne: vi.fn(), create: vi.fn() }));
vi.mock("@/models/admin", () => ({ NotificationEvent: { findOne: mocks.findOne, create: mocks.create } }));
vi.mock("@/lib/domain/queries", () => ({ authorizedScopeBranchIds: vi.fn() }));

import { createNotifications } from "@/lib/domain/notification-service";

function query(value: unknown) {
  return { session: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(value) };
}
const input = {
  branchId: "64b000000000000000000002", entityId: "64b000000000000000000003",
  type: "eway_bill.expiry", title: "Expiry review", body: "Review the manual register entry", dedupeKey: "eway:test:expiry",
};

describe("notification dedupe transaction boundaries", () => {
  beforeEach(() => vi.resetAllMocks());

  it("rereads the winner after a standalone duplicate-key race", async () => {
    const existing = { _id: "64b000000000000000000004", dedupeKey: input.dedupeKey };
    mocks.findOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query(existing));
    mocks.create.mockRejectedValue(Object.assign(new Error("duplicate"), { code: 11000 }));
    await expect(createNotifications(input)).resolves.toBe(existing);
    expect(mocks.findOne).toHaveBeenCalledTimes(2);
  });

  it("does not reread inside an aborted caller transaction", async () => {
    const session = { inTransaction: () => true } as unknown as ClientSession;
    mocks.findOne.mockReturnValue(query(null));
    mocks.create.mockRejectedValue(Object.assign(new Error("duplicate"), { code: 11000 }));
    await expect(createNotifications(input, session)).rejects.toMatchObject({ code: 11000 });
    expect(mocks.findOne).toHaveBeenCalledTimes(1);
  });
});
