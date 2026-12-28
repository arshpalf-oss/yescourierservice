import { Types } from "mongoose";
import { CreditAccount, Customer } from "@/models/core";
import { Shipment } from "@/models/operations";
import { CashCollection, Invoice } from "@/models/finance";
import { CashBookEntry, LedgerEntry } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema, cashBookEntrySchema, ledgerEntrySchema } from "@/lib/validation/schemas";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { ForbiddenError, NotFoundError, ValidationError, ConflictError } from "@/lib/domain/errors";
import { branchForMutation } from "@/lib/domain/masters";
import { createRegister, listRegister } from "@/lib/domain/load-household";
import { changeAccountBalance } from "@/lib/domain/ledger";
import { getSettings } from "@/lib/domain/settings";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";
import { isCentAmount, toCents } from "@/lib/money";

type Loose = Record<string, any>;
type ListInput = z.infer<typeof adminListSchema>;
const istStart = (date: string) => new Date(`${date}T00:00:00+05:30`);
const financialAmount = (value: unknown, label: string) => {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || !isCentAmount(amount)) throw new ConflictError(`${label} has invalid cent precision; finance reconciliation is required`);
  return amount;
};

function assertFinanceRead(actor: ActorContext) {
  if (!hasPermission(actor, PERMISSIONS.ledgerView) && !hasPermission(actor, PERMISSIONS.financeView) && !hasPermission(actor, PERMISSIONS.reportsFinancial)) throw new ForbiddenError("Financial ledger access is restricted");
}

async function customerForActor(customerId: string, actor: ActorContext) {
  const customer = await Customer.findById(customerId).lean();
  if (!customer) throw new NotFoundError("Customer");
  await branchForMutation(actor, String(customer.homeBranch));
  return customer;
}

export async function createManualLedgerEntry(input: z.infer<typeof ledgerEntrySchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ledgerManage);
  assertPermission(actor, PERMISSIONS.financeManage);
  if (!["manual_debit", "manual_credit", "adjustment"].includes(input.entryType)) throw new ForbiddenError("Invoice, payment, COD and cash entries must be created by their source workflow");
  if (input.entryType === "manual_debit" && input.direction !== "debit" || input.entryType === "manual_credit" && input.direction !== "credit") throw new ValidationError("Entry type and direction do not match");
  if (!isCentAmount(input.amount)) throw new ValidationError("Ledger amount must use cent precision");
  return createRegister(LedgerEntry, input, actor, input.branchId, "LedgerEntry", "ledger.manual_adjustment", async (session) => {
    const customer = await Customer.findById(input.customerId).session(session).lean();
    if (!customer) throw new NotFoundError("Customer");
    if (String(customer.homeBranch) !== input.branchId) throw new ValidationError("Ledger entry branch must be the customer home branch");
    if (input.shipmentId) {
      const shipment = await Shipment.findById(input.shipmentId).session(session).lean();
      if (!shipment || String(shipment.customerAccountSnapshot?.customerId ?? "") !== String(customer._id)) throw new ValidationError("Shipment and customer ledger links do not match");
    }
    if (input.invoiceId) {
      const invoice = await Invoice.findById(input.invoiceId).session(session).lean();
      if (!invoice || String(invoice.customer) !== String(customer._id)) throw new ValidationError("Invoice and customer ledger links do not match");
    }
    if (input.collectionId) {
      const collection = await CashCollection.findById(input.collectionId).session(session).lean();
      if (!collection || String(collection.customer ?? "") !== String(customer._id) || String(collection.branch) !== input.branchId) throw new ValidationError("Collection and customer ledger links do not match");
    }
    const delta = input.direction === "debit" ? input.amount : -input.amount;
    await changeAccountBalance(String(customer._id), input.balanceField, delta, session);
    const account = await CreditAccount.findOne({ customer: customer._id }).session(session).lean();
    if (!account) throw new ConflictError("Credit account disappeared during ledger adjustment");
    const settings = await getSettings();
    const entryNumber = await nextFormattedNumber(settings.operations.ledgerPrefix, "ledger-entry", session);
    return { entryNumber, branch: input.branchId, customer: customer._id, shipment: input.shipmentId, invoice: input.invoiceId, collection: input.collectionId,
      entryType: input.entryType, direction: input.direction, amount: input.amount, balanceField: input.balanceField, balanceAfter: Number(account[input.balanceField]),
      entryDate: istStart(input.entryDate), reference: input.reference, reason: input.reason, sourceType: input.entryType,
      sourceId: input.shipmentId ?? input.invoiceId ?? input.collectionId };
  });
}

export async function listLedgerEntries(actor: ActorContext, input: ListInput) {
  assertFinanceRead(actor);
  const extra: Loose[] = [];
  if (input.customerId) { await customerForActor(input.customerId, actor); extra.push({ customer: input.customerId }); }
  return listRegister(LedgerEntry, actor, { ...input, status: undefined }, ["branch"], ["entryNumber", "reference", "reason"], "branch customer shipment invoice collection", extra);
}

export async function createCashBookEntry(input: z.infer<typeof cashBookEntrySchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ledgerManage);
  assertPermission(actor, PERMISSIONS.financeManage);
  if (!isCentAmount(input.amount)) throw new ValidationError("Cash-book amount must use cent precision");
  return createRegister(CashBookEntry, input, actor, input.branchId, "CashBookEntry", "cash_book.entry_created", async (session) => {
    if (input.collectionId) {
      const collection = await CashCollection.findById(input.collectionId).session(session).lean();
      if (!collection || String(collection.branch) !== input.branchId) throw new ValidationError("Collection and cash-book branch do not match");
      if (!["collected", "remitted", "reconciled"].includes(collection.status)) throw new ConflictError("Record the collection through the finance workflow before adding its cash-book receipt");
      if (toCents(collection.amount) !== toCents(input.amount)) throw new ConflictError("Cash-book receipt must equal the linked collection amount");
      const duplicate = await CashBookEntry.findOne({ collection: collection._id }).session(session).lean();
      if (duplicate) throw new ConflictError("This collection already has a cash-book entry");
    }
    const settings = await getSettings();
    const entryNumber = await nextFormattedNumber(settings.operations.cashBookPrefix, "cash-book-entry", session);
    return { entryNumber, branch: input.branchId, entryType: input.entryType, amount: input.amount, paymentMode: input.paymentMode, reference: input.reference,
      reason: input.reason, collection: input.collectionId, entryDate: istStart(input.entryDate) };
  });
}

export async function listCashBookEntries(actor: ActorContext, input: ListInput) {
  assertFinanceRead(actor);
  return listRegister(CashBookEntry, actor, { ...input, status: undefined }, ["branch"], ["entryNumber", "reference", "reason"], "branch collection");
}

export async function customerLedgerData(actor: ActorContext, customerId: string, input: ListInput) {
  assertFinanceRead(actor);
  const customer = await customerForActor(customerId, actor);
  const ids = await scopeBranchIds(actor);
  const branchScope = anyBranchScope(ids, ["branch"]);
  const shipmentScope = anyBranchScope(ids, ["originBranch", "currentBranch", "destinationBranch"]);
  const [manual, invoices, collections, shipments, account] = await Promise.all([
    LedgerEntry.find({ ...branchScope, customer: customer._id }).sort({ entryDate: 1, createdAt: 1 }).limit(5000).lean(),
    Invoice.find({ customer: customer._id }).sort({ issueDate: 1, createdAt: 1 }).limit(5000).lean(),
    CashCollection.find({ ...branchScope, customer: customer._id, status: { $in: ["collected", "remitted", "reconciled"] } }).sort({ collectedAt: 1, createdAt: 1 }).limit(5000).lean(),
    Shipment.find({ ...shipmentScope, "customerAccountSnapshot.customerId": String(customer._id) }).select("awbNumber bookingDate paymentSnapshot pricingSnapshot invoice currentStatus").sort({ bookingDate: 1 }).limit(5000).lean(),
    CreditAccount.findOne({ customer: customer._id }).lean(),
  ]);
  const movements: Loose[] = [];
  for (const entry of manual) movements.push({ id: String(entry._id), date: entry.entryDate, type: entry.entryType, reference: entry.entryNumber, description: entry.reason,
    balanceField: entry.balanceField, debit: entry.direction === "debit" ? financialAmount(entry.amount, "Ledger entry") : 0, credit: entry.direction === "credit" ? financialAmount(entry.amount, "Ledger entry") : 0, source: "Manual ledger" });
  const invoicedShipmentIds = new Set(invoices.flatMap((invoice) => invoice.shipmentIds.map(String)));
  for (const invoice of invoices) movements.push({ id: String(invoice._id), date: invoice.issueDate, type: "invoice", reference: invoice.invoiceNumber, description: "Invoice issued",
    balanceField: "outstandingBalance", debit: financialAmount(invoice.total, "Invoice total"), credit: 0, source: "Invoice" });
  for (const shipment of shipments) {
    if (invoicedShipmentIds.has(String(shipment._id)) || shipment.invoice) continue;
    const paymentType = String(shipment.paymentSnapshot?.paymentType ?? "");
    if (paymentType === "credit") movements.push({ id: String(shipment._id), date: shipment.bookingDate, type: "booking", reference: shipment.awbNumber, description: "Credit booking charge",
      balanceField: "outstandingBalance", debit: financialAmount(shipment.pricingSnapshot?.total, "Shipment booking total"), credit: 0, source: "Shipment" });
    if (paymentType === "cod") movements.push({ id: String(shipment._id), date: shipment.bookingDate, type: "cod_booking", reference: shipment.awbNumber, description: "COD booking reservation",
      balanceField: "codOutstanding", debit: financialAmount(shipment.paymentSnapshot?.codAmount, "Shipment COD amount"), credit: 0, source: "Shipment" });
  }
  for (const collection of collections) {
    const shipment = collection.shipment ? shipments.find((item) => String(item._id) === String(collection.shipment)) : undefined;
    const balanceField = collection.invoice || shipment?.paymentSnapshot?.paymentType === "credit" ? "outstandingBalance" : "codOutstanding";
    movements.push({ id: String(collection._id), date: collection.collectedAt ?? collection.createdAt, type: "payment", reference: collection.collectionNumber, description: collection.reference || "Collection recorded",
      balanceField, debit: 0, credit: financialAmount(collection.amount, "Collection amount"), source: "Collection" });
  }
  movements.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const sourceCapped = [manual, invoices, collections, shipments].some((records) => records.length === 5000);
  const query = (input.q ?? "").trim().toLowerCase();
  const filteredMovements = query ? movements.filter((movement) => `${movement.reference} ${movement.description} ${movement.type}`.toLowerCase().includes(query)) : movements;
  const totals = { debit: 0, credit: 0, outstandingMovement: 0, codMovement: 0 };
  for (const movement of filteredMovements) {
    totals.debit = Math.round((totals.debit + Number(movement.debit)) * 100) / 100;
    totals.credit = Math.round((totals.credit + Number(movement.credit)) * 100) / 100;
    const signed = Number(movement.debit) - Number(movement.credit);
    if (movement.balanceField === "codOutstanding") totals.codMovement = Math.round((totals.codMovement + signed) * 100) / 100;
    else totals.outstandingMovement = Math.round((totals.outstandingMovement + signed) * 100) / 100;
  }
  return { customer: { _id: String(customer._id), customerCode: customer.customerCode, name: customer.name, homeBranch: String(customer.homeBranch) }, movements: filteredMovements,
    balances: { outstandingBalance: Number(account?.outstandingBalance ?? customer.outstandingBalance ?? 0), codOutstanding: Number(account?.codOutstanding ?? customer.codOutstanding ?? 0), creditLimit: Number(account?.creditLimit ?? customer.creditLimit ?? 0), codLimit: Number(account?.codLimit ?? customer.codLimit ?? 0) },
    totals, complete: !sourceCapped, generatedAt: new Date().toISOString() };
}

export async function accountingDashboardData(actor: ActorContext) {
  assertFinanceRead(actor);
  const ids = await scopeBranchIds(actor);
  const objectIds = ids?.map((id) => new Types.ObjectId(id));
  const customerScope = ids ? { "customer.homeBranch": { $in: objectIds } } : {};
  const branchScope = anyBranchScope(ids, ["branch"]);
  const [accounts, invoices, collections, cashBook] = await Promise.all([
    CreditAccount.aggregate([{ $lookup: { from: Customer.collection.name, localField: "customer", foreignField: "_id", as: "customer" } }, { $unwind: "$customer" }, { $match: customerScope }, { $group: { _id: null, credit: { $sum: "$outstandingBalance" }, cod: { $sum: "$codOutstanding" }, creditLimit: { $sum: "$creditLimit" }, codLimit: { $sum: "$codLimit" } } }]),
    Invoice.aggregate([{ $lookup: { from: Customer.collection.name, localField: "customer", foreignField: "_id", as: "customer" } }, { $unwind: "$customer" }, { $match: customerScope }, { $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$total" }, balance: { $sum: "$balance" } } }]),
    CashCollection.aggregate([{ $match: branchScope }, { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
    CashBookEntry.aggregate([{ $match: branchScope }, { $group: { _id: "$entryType", count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
  ]);
  return { scope: ids ? "branch" : "national", accounts: accounts[0] ?? { credit: 0, cod: 0, creditLimit: 0, codLimit: 0 }, invoices, collections, cashBook, generatedAt: new Date().toISOString() };
}

export async function getCashBookEntry(id: string, actor: ActorContext) {
  assertFinanceRead(actor);
  const record = await CashBookEntry.findById(id).lean();
  if (!record) throw new NotFoundError("Cash-book entry");
  await branchForMutation(actor, String(record.branch));
  return record;
}

export async function getLedgerEntry(id: string, actor: ActorContext) {
  assertFinanceRead(actor);
  const record = await LedgerEntry.findById(id).lean();
  if (!record) throw new NotFoundError("Ledger entry");
  await branchForMutation(actor, String(record.branch));
  return record;
}
