import type { ClientSession } from "mongoose";
import { CreditAccount, Customer } from "@/models/core";
import { ConflictError } from "@/lib/domain/errors";
import { isCentAmount } from "@/lib/money";

export type LedgerBalanceField = "outstandingBalance" | "codOutstanding";

/**
 * Atomically changes both the credit-account ledger and its customer snapshot.
 * Positive changes enforce active status and the relevant limit; negative changes
 * enforce a non-negative balance. Any failed half aborts the caller's transaction.
 */
export async function changeAccountBalance(
  customerId: string,
  field: LedgerBalanceField,
  delta: number,
  session: ClientSession,
  expectedAccountVersion?: number,
): Promise<void> {
  if (!isCentAmount(delta)) throw new ConflictError("Ledger adjustment must be a finite amount with at most two decimal places");
  const amount = Math.round(delta * 100) / 100;
  if (amount === 0) return;
  const limitField = field === "outstandingBalance" ? "creditLimit" : "codLimit";
  const accountFilter: Record<string, unknown> = { customer: customerId };
  const customerFilter: Record<string, unknown> = { _id: customerId };
  if (expectedAccountVersion !== undefined) accountFilter.version = expectedAccountVersion;
  if (amount > 0) {
    Object.assign(accountFilter, { status: "active", $expr: { $lte: [{ $add: [{ $ifNull: [`$${field}`, 0] }, amount] }, { $ifNull: [`$${limitField}`, 0] }] } });
    Object.assign(customerFilter, { accountStatus: "active" });
  } else {
    accountFilter[field] = { $gte: -amount };
  }
  const account = await CreditAccount.findOneAndUpdate(accountFilter, { $inc: { [field]: amount, version: 1 } }, { new: true, session });
  if (!account) throw new ConflictError(amount > 0 ? "Customer is not eligible, the account changed concurrently, or the available limit is insufficient" : "Customer balance is insufficient or changed concurrently");
  // The customer snapshot must start at the same value and use the same limit as
  // the credit account. Otherwise two individually valid updates could commit and
  // preserve a pre-existing divergence between the authoritative account and its
  // denormalized customer snapshot. The caller's transaction rolls back the first
  // update when this predicate fails.
  const updatedBalance = Number(account[field]);
  if (!isCentAmount(updatedBalance)) throw new ConflictError("Stored customer balance must use cent precision; no financial mutation was committed");
  // Round only the derived comparison value to avoid binary floating-point noise
  // (for example 0.3 - 0.1); the stored balance itself was validated above.
  const previousBalance = Math.round((updatedBalance - amount) * 100) / 100;
  customerFilter[field] = previousBalance;
  if (amount > 0) {
    const limit = Number(account[limitField]);
    if (!isCentAmount(limit)) throw new ConflictError("Stored customer limit must use cent precision; no financial mutation was committed");
    customerFilter[limitField] = limit;
  }
  const customer = await Customer.findOneAndUpdate(customerFilter, { $inc: { [field]: amount } }, { new: true, session });
  if (!customer) throw new ConflictError("Customer snapshot does not match the credit account or changed concurrently; no financial mutation was committed");
}

export async function reduceAccountBalance(customerId: string, field: LedgerBalanceField, amount: number, session: ClientSession, expectedAccountVersion?: number) {
  await changeAccountBalance(customerId, field, -Math.abs(amount), session, expectedAccountVersion);
}
