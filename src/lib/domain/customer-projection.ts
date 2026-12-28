import type { ActorContext } from "@/types/domain";
import { canViewCustomerFinance } from "@/lib/permissions";

/** Allow-list for customer mutation responses; never serialize a raw Customer doc. */
export function customerProjection(value: unknown, actor: ActorContext) {
  const record = (value && typeof value === "object" && "toObject" in value && typeof (value as { toObject?: unknown }).toObject === "function"
    ? (value as { toObject: () => unknown }).toObject() : value) as Record<string, any> | null;
  if (!record) return null;
  const financial = canViewCustomerFinance(actor);
  return {
    _id: record._id, customerCode: record.customerCode, name: record.name, mobile: record.mobile, email: record.email,
    company: record.company, gstNumber: record.gstNumber, address: record.address, city: record.city, state: record.state,
    pinCode: record.pinCode, type: record.type, accountStatus: record.accountStatus, homeBranch: record.homeBranch,
    createdAt: record.createdAt, updatedAt: record.updatedAt, archivedAt: record.archivedAt,
    ...(financial ? { creditLimit: record.creditLimit, codLimit: record.codLimit, outstandingBalance: record.outstandingBalance, codOutstanding: record.codOutstanding } : {}),
  };
}
