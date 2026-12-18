import { PAYMENT_TYPES, type CUSTOMER_TYPES } from "@/types/domain";
import { ConflictError, ForbiddenError } from "@/lib/domain/errors";

export type PaymentType = (typeof PAYMENT_TYPES)[number];
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export interface EligibilityAccount {
  type: CustomerType; accountStatus: "active" | "suspended" | "closed";
  creditLimit: number; codLimit: number; outstandingBalance: number; codOutstanding: number;
  accountStatusCode?: "active" | "suspended" | "closed";
}

export function assertCreditCodEligibility(
  customer: EligibilityAccount | null,
  paymentType: PaymentType,
  amount: number,
  codAmount = 0,
): void {
  if (paymentType === "paid_counter" || paymentType === "pending_manual") return;
  if (!customer) throw new ForbiddenError("Credit and COD require an approved customer account");
  if (customer.accountStatus !== "active" || customer.accountStatusCode === "suspended" || customer.accountStatusCode === "closed") {
    throw new ForbiddenError("The customer account is not active");
  }
  if (paymentType === "credit") {
    if (customer.type !== "credit_approved") throw new ForbiddenError("This customer is not approved for credit");
    if (customer.creditLimit <= 0) throw new ForbiddenError("This customer has no credit limit");
    if (customer.outstandingBalance + amount > customer.creditLimit) {
      throw new ConflictError(`Credit limit exceeded. Available credit is ${Math.max(0, customer.creditLimit - customer.outstandingBalance).toFixed(2)} INR`);
    }
  }
  if (paymentType === "cod") {
    if (customer.type !== "cod_approved") throw new ForbiddenError("This customer is not approved for COD");
    if (codAmount <= 0) throw new ConflictError("COD amount must be greater than zero");
    if (customer.codLimit <= 0) throw new ForbiddenError("This customer has no COD limit");
    if (customer.codOutstanding + codAmount > customer.codLimit) {
      throw new ConflictError(`COD limit exceeded. Available COD limit is ${Math.max(0, customer.codLimit - customer.codOutstanding).toFixed(2)} INR`);
    }
  }
}
