import type { ClientSession } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accountUpdate: vi.fn(),
  customerUpdate: vi.fn(),
}));

vi.mock("@/models/core", () => ({
  CreditAccount: { findOneAndUpdate: mocks.accountUpdate },
  Customer: { findOneAndUpdate: mocks.customerUpdate },
}));

import { changeAccountBalance, reduceAccountBalance } from "@/lib/domain/ledger";

const session = { id: "transaction" } as unknown as ClientSession;

describe("account ledger predicates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("requires the customer snapshot and limit to agree before a credit increase", async () => {
    mocks.accountUpdate.mockResolvedValue({ outstandingBalance: 110, creditLimit: 500, version: 1 });
    mocks.customerUpdate.mockResolvedValue({ _id: "customer-1", outstandingBalance: 110 });

    await changeAccountBalance("customer-1", "outstandingBalance", 10, session, 0);

    expect(mocks.accountUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "customer-1", version: 0, status: "active" }),
      { $inc: { outstandingBalance: 10, version: 1 } },
      { new: true, session },
    );
    expect(mocks.customerUpdate).toHaveBeenCalledWith(
      { _id: "customer-1", accountStatus: "active", outstandingBalance: 100, creditLimit: 500 },
      { $inc: { outstandingBalance: 10 } },
      { new: true, session },
    );
  });

  it("uses the pre-update account balance as the customer compare-and-set value", async () => {
    mocks.accountUpdate.mockResolvedValue({ codOutstanding: 80, codLimit: 200, version: 3 });
    mocks.customerUpdate.mockResolvedValue({ _id: "customer-1", codOutstanding: 80 });

    await reduceAccountBalance("customer-1", "codOutstanding", 20, session, 2);

    expect(mocks.accountUpdate).toHaveBeenCalledWith(
      { customer: "customer-1", version: 2, codOutstanding: { $gte: 20 } },
      { $inc: { codOutstanding: -20, version: 1 } },
      { new: true, session },
    );
    expect(mocks.customerUpdate).toHaveBeenCalledWith(
      { _id: "customer-1", codOutstanding: 100 },
      { $inc: { codOutstanding: -20 } },
      { new: true, session },
    );
  });

  it("fails when the customer snapshot diverged instead of committing two different balances", async () => {
    mocks.accountUpdate.mockResolvedValue({ outstandingBalance: 110, creditLimit: 500, version: 1 });
    mocks.customerUpdate.mockResolvedValue(null);

    await expect(changeAccountBalance("customer-1", "outstandingBalance", 10, session)).rejects.toThrow(/snapshot does not match/i);
    expect(mocks.customerUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not touch the customer snapshot when the account predicate fails", async () => {
    mocks.accountUpdate.mockResolvedValue(null);

    await expect(reduceAccountBalance("customer-1", "outstandingBalance", 20, session)).rejects.toThrow(/insufficient|changed concurrently/i);
    expect(mocks.customerUpdate).not.toHaveBeenCalled();
  });

  it("accepts binary floating-point noise while comparing the previous cent value", async () => {
    mocks.accountUpdate.mockResolvedValue({ outstandingBalance: 0.1 + 0.2, creditLimit: 500, version: 1 });
    mocks.customerUpdate.mockResolvedValue({ _id: "customer-1", outstandingBalance: 0.1 + 0.2 });

    await changeAccountBalance("customer-1", "outstandingBalance", 0.1, session);

    expect(mocks.customerUpdate).toHaveBeenCalledWith(
      { _id: "customer-1", accountStatus: "active", outstandingBalance: 0.2, creditLimit: 500 },
      { $inc: { outstandingBalance: 0.1 } },
      { new: true, session },
    );
  });

  it("rejects non-finite, sub-cent, and no-op changes before writing", async () => {
    await expect(changeAccountBalance("customer-1", "outstandingBalance", Number.NaN, session)).rejects.toThrow(/finite/i);
    await expect(changeAccountBalance("customer-1", "outstandingBalance", 1.001, session)).rejects.toThrow(/two decimal places/i);
    await changeAccountBalance("customer-1", "outstandingBalance", 0, session);
    expect(mocks.accountUpdate).not.toHaveBeenCalled();
    expect(mocks.customerUpdate).not.toHaveBeenCalled();
  });
});
