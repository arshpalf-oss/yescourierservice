import { Branch, CreditAccount, Customer } from "@/models/core";
import { Shipment } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import type { creditAdjustmentSchema, customerSchema, customerUpdateSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, canViewCustomerFinance, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { auditLog } from "@/lib/security/audit";
import { changeAccountBalance } from "@/lib/domain/ledger";
import { isCentAmount } from "@/lib/money";
import { scopeBranchIds } from "@/lib/domain/queries";

async function customerBranch(customerId: string, actor: ActorContext) {
  const customer = await Customer.findById(customerId).lean();
  if (!customer) throw new NotFoundError("Customer");
  const branch = await Branch.findById(customer.homeBranch).lean();
  if (!branch) throw new NotFoundError("Customer home branch");
  assertBranchAccess(actor, branch);
  return { customer, branch };
}

export async function createCustomer(input: z.infer<typeof customerSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.customerManage);
  const branch = await Branch.findOne({ _id: input.homeBranchId, active: true }).lean();
  if (!branch) throw new NotFoundError("Active home branch");
  assertBranchAccess(actor, branch);
  const creditChange = ["credit_approved", "cod_approved"].includes(input.type) || input.creditLimit > 0 || input.codLimit > 0 || input.accountStatus !== "active";
  if (creditChange) assertPermission(actor, PERMISSIONS.creditManage);
  return withTransaction(async (session) => {
    const customerCode = await nextFormattedNumber("YCS-CUST", "customer", session);
    const { homeBranchId, ...values } = input;
    const [customer] = await Customer.create([{ ...values, customerCode, homeBranch: homeBranchId, outstandingBalance: 0, codOutstanding: 0,
      approvedBy: creditChange ? actor.userId : undefined }], { session });
    if (!customer) throw new ConflictError("Customer could not be created");
    await CreditAccount.create([{ customer: customer._id, status: input.accountStatus, creditLimit: input.creditLimit, codLimit: input.codLimit, outstandingBalance: 0, codOutstanding: 0 }], { session });
    await auditLog(actor, { action: "customer.created", entityType: "Customer", entityId: String(customer._id), newValue: { customerCode, name: customer.name, type: customer.type, creditLimit: customer.creditLimit, codLimit: customer.codLimit }, branchId: homeBranchId }, session);
    return customer;
  });
}

export async function updateCustomer(id: string, input: z.infer<typeof customerUpdateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.customerManage);
  const { customer } = await customerBranch(id, actor);
  if (input.homeBranchId) {
    const branch = await Branch.findOne({ _id: input.homeBranchId, active: true }).lean();
    if (!branch) throw new NotFoundError("Active home branch");
    assertBranchAccess(actor, branch);
  }
  const oldValue = { name: customer.name, mobile: customer.mobile, address: customer.address, city: customer.city, state: customer.state, pinCode: customer.pinCode, homeBranch: customer.homeBranch };
  const { homeBranchId, reason, ...values } = input;
  const updated = await Customer.findOneAndUpdate({ _id: id }, { $set: { ...values, ...(homeBranchId ? { homeBranch: homeBranchId } : {}) } }, { new: true });
  if (!updated) throw new NotFoundError("Customer");
  await auditLog(actor, { action: "customer.updated", entityType: "Customer", entityId: id, oldValue, newValue: values, reason, branchId: String(customer.homeBranch) });
  return updated;
}

export async function adjustCreditAccount(input: z.infer<typeof creditAdjustmentSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.creditManage);
  const { customer, branch } = await customerBranch(input.customerId, actor);
  return withTransaction(async (session) => {
    const account = await CreditAccount.findOne({ customer: customer._id }).session(session);
    if (!account) throw new NotFoundError("CreditAccount");
    const customerDoc = await Customer.findById(customer._id).session(session);
    if (!customerDoc) throw new NotFoundError("Customer");
    const oldValue = { type: customerDoc.type, status: account.status, creditLimit: account.creditLimit, codLimit: account.codLimit, outstandingBalance: account.outstandingBalance, codOutstanding: account.codOutstanding };
    if (input.type === "outstanding" || input.type === "cod_outstanding") {
      if (input.value === undefined) throw new ValidationError("A signed adjustment value is required");
      const field = input.type === "outstanding" ? "outstandingBalance" : "codOutstanding";
      await changeAccountBalance(String(customer._id), field, input.value, session, account.version);
      const [updatedAccount, updatedCustomer] = await Promise.all([CreditAccount.findById(account._id).session(session), Customer.findById(customer._id).session(session)]);
      if (!updatedAccount || !updatedCustomer) throw new ConflictError("Credit account changed concurrently; adjustment was not committed");
      const newValue = { type: updatedCustomer.type, status: updatedAccount.status, creditLimit: updatedAccount.creditLimit, codLimit: updatedAccount.codLimit, outstandingBalance: updatedAccount.outstandingBalance, codOutstanding: updatedAccount.codOutstanding };
      await auditLog(actor, { action: "credit.adjusted", entityType: "CreditAccount", entityId: String(account._id), oldValue, newValue, reason: input.reason, branchId: String(branch._id) }, session);
      return { customer: updatedCustomer, account: updatedAccount };
    }

    const moneyFields = ["creditLimit", "codLimit", "outstandingBalance", "codOutstanding"] as const;
    if (moneyFields.some((field) => Math.round(Number(customerDoc[field]) * 100) !== Math.round(Number(account[field]) * 100)) || customerDoc.accountStatus !== account.status) {
      throw new ConflictError("Customer and credit-account snapshots do not match; reconcile them before changing account settings");
    }
    const accountSet: Record<string, unknown> = {};
    const customerSet: Record<string, unknown> = { approvedBy: actor.userId };
    if (input.type === "credit_limit" || input.type === "cod_limit") {
      if (input.value === undefined || input.value < 0 || !isCentAmount(input.value)) throw new ValidationError("Limits must be non-negative absolute values with at most two decimal places");
      if (input.type === "credit_limit") {
        if (input.value < account.outstandingBalance) throw new ConflictError("Credit limit cannot be below outstanding balance");
        accountSet.creditLimit = input.value; customerSet.creditLimit = input.value;
      } else {
        if (input.value < account.codOutstanding) throw new ConflictError("COD limit cannot be below COD outstanding");
        accountSet.codLimit = input.value; customerSet.codLimit = input.value;
      }
    } else if (input.type === "status") {
      if (!input.status) throw new ValidationError("Account status is required");
      accountSet.status = input.status; customerSet.accountStatus = input.status;
    } else if (input.type === "customer_type") {
      if (!input.customerType) throw new ValidationError("Customer type is required");
      if (["walk_in", "regular"].includes(input.customerType) && (account.outstandingBalance > 0 || account.codOutstanding > 0)) throw new ConflictError("Settle outstanding balances before removing credit/COD approval");
      customerSet.type = input.customerType;
      if (["walk_in", "regular"].includes(input.customerType)) {
        accountSet.creditLimit = 0; accountSet.codLimit = 0; customerSet.creditLimit = 0; customerSet.codLimit = 0;
      }
    }
    const updatedAccount = await CreditAccount.findOneAndUpdate({ _id: account._id, version: account.version,
      outstandingBalance: account.outstandingBalance, codOutstanding: account.codOutstanding }, { $set: accountSet, $inc: { version: 1 } }, { new: true, session });
    if (!updatedAccount) throw new ConflictError("Credit account changed concurrently; adjustment was not committed");
    const updatedCustomer = await Customer.findOneAndUpdate({ _id: customer._id, type: customerDoc.type, accountStatus: customerDoc.accountStatus,
      creditLimit: customerDoc.creditLimit, codLimit: customerDoc.codLimit, outstandingBalance: customerDoc.outstandingBalance, codOutstanding: customerDoc.codOutstanding,
    }, { $set: customerSet }, { new: true, session });
    if (!updatedCustomer) throw new ConflictError("Customer snapshot changed concurrently; adjustment was not committed");
    const newValue = { type: updatedCustomer.type, status: updatedAccount.status, creditLimit: updatedAccount.creditLimit, codLimit: updatedAccount.codLimit, outstandingBalance: updatedAccount.outstandingBalance, codOutstanding: updatedAccount.codOutstanding };
    await auditLog(actor, { action: "credit.adjusted", entityType: "CreditAccount", entityId: String(account._id), oldValue, newValue, reason: input.reason, branchId: String(branch._id) }, session);
    return { customer: updatedCustomer, account: updatedAccount };
  });
}

export async function archiveCustomer(id: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.customerManage);
  const { customer } = await customerBranch(id, actor);
  if (customer.outstandingBalance || customer.codOutstanding) throw new ConflictError("Customer has outstanding balances");
  const active = await Shipment.countDocuments({ "customerAccountSnapshot.customerId": id, currentStatus: { $nin: ["delivered", "returned_to_sender", "cancelled"] } });
  if (active) throw new ConflictError("Customer has active shipments");
  const updated = await Customer.findOneAndUpdate({ _id: id }, { $set: { archivedAt: new Date(), accountStatus: "closed" } }, { new: true });
  await CreditAccount.updateOne({ customer: id }, { $set: { status: "closed" } });
  await auditLog(actor, { action: "customer.archived", entityType: "Customer", entityId: id, oldValue: { archived: false }, newValue: { archived: true }, reason, branchId: String(customer.homeBranch) });
  return updated;
}

export async function listCustomers(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.customerView);
  const filter: Record<string, unknown> = { archivedAt: { $exists: false } };
  const branchIds = await scopeBranchIds(actor);
  if (branchIds) {
    if (!branchIds.length) return [];
    filter.homeBranch = { $in: branchIds };
  }
  const financialFields = canViewCustomerFinance(actor) ? " creditLimit codLimit outstandingBalance codOutstanding" : "";
  return Customer.find(filter).select(`customerCode name mobile email company gstNumber address city state pinCode type accountStatus homeBranch createdAt${financialFields}`).sort({ name: 1 }).limit(500).lean();
}
