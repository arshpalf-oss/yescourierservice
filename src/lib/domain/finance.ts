import { Branch, Customer } from "@/models/core";
import { Shipment } from "@/models/operations";
import { CashCollection, Invoice, InvoiceItem, Remittance } from "@/models/finance";
import type { ActorContext } from "@/types/domain";
import type { collectionSchema, invoiceCreateSchema, invoicePaymentSchema, remittanceSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog, notify } from "@/lib/security/audit";
import { formatSequentialNumber, nextFormattedNumber, nextSequence } from "@/lib/domain/numbers";
import { getSettings } from "@/lib/domain/settings";
import { changeAccountBalance, reduceAccountBalance } from "@/lib/domain/ledger";
import { isCentAmount, toCents } from "@/lib/money";
import { invoicePeriod } from "@/lib/domain/invoice-period";

async function activeBranch(id: string, actor: ActorContext) {
  const branch = await Branch.findOne({ _id: id, active: true }).lean();
  if (!branch) throw new NotFoundError("Active branch");
  assertBranchAccess(actor, branch);
  return branch;
}

export async function recordCollection(input: z.infer<typeof collectionSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.financeManage);
  if (!isCentAmount(input.amount)) throw new ValidationError("Collection amount must use at most two decimal places");
  if (input.paymentMode !== "cash" && (!input.reference || input.reference.trim().length < 3)) throw new ValidationError("A reference is required for UPI or bank collection");
  const branch = await activeBranch(input.branchId, actor);
  return withTransaction(async (session) => {
    const collection = await CashCollection.findOne({ _id: input.collectionId, branch: branch._id }).session(session);
    if (!collection) throw new NotFoundError("Cash collection at this branch");
    if (collection.status !== "expected") throw new ConflictError("Collection has already been collected, remitted, reconciled, or cancelled");
    if (!isCentAmount(collection.amount)) throw new ConflictError("Stored collection amount must use cent precision; finance reconciliation is required");
    if (collection.invoice) throw new ConflictError("Invoice collections must be recorded through invoice payment");
    if (input.shipmentId && String(collection.shipment ?? "") !== input.shipmentId) throw new ConflictError("Collection and shipment references do not match");
    if (Math.round(input.amount * 100) !== Math.round(collection.amount * 100)) throw new ConflictError(`Collection requires the exact recorded amount ${collection.amount}`);
    const shipment = collection.shipment ? await Shipment.findById(collection.shipment).session(session) : null;
    if (collection.shipment && !shipment) throw new NotFoundError("Shipment");
    const paymentType = String(shipment?.paymentSnapshot?.paymentType ?? "");
    const due = Number(shipment?.paymentSnapshot?.amountDue ?? 0);
    const paid = Number(shipment?.paymentSnapshot?.amountPaid ?? 0);
    const codAmount = Number(shipment?.paymentSnapshot?.codAmount ?? 0);
    const bookingAmount = Number(shipment?.paymentSnapshot?.bookingAmount ?? shipment?.pricingSnapshot?.total ?? 0);
    const collectionCustomerId = collection.customer ? String(collection.customer) : undefined;
    const shipmentCustomerId = shipment?.customerAccountSnapshot?.customerId ? String(shipment.customerAccountSnapshot.customerId) : undefined;
    let settledShipmentTotal = 0;
    if (shipment) {
      if (String(shipment.currentBranch) !== input.branchId) throw new ConflictError("Collection branch must be the shipment's current branch");
      if (["cancelled", "returned_to_sender"].includes(shipment.currentStatus)) throw new ConflictError("A cancelled or returned shipment cannot receive a recipient collection; finance must reconcile its expected row");
      if (shipment.invoice) throw new ConflictError("This shipment is invoiced; record payment against its invoice to prevent duplicate collection");
      if (!["cod", "pending_manual"].includes(paymentType)) throw new ConflictError("Only an expected COD or manual shipment collection can be recorded here; credit and counter-paid shipments use their own settlement workflow");
      if (![due, paid, codAmount, bookingAmount].every(isCentAmount) || due <= 0 || paid < 0) throw new ConflictError("Shipment payment snapshot is invalid or uses sub-cent precision; finance must reconcile it before collection");
      if (Math.round(collection.amount * 100) !== Math.round(due * 100)) throw new ConflictError("Expected collection does not match the shipment amount due; finance must correct the ledger before collection");
      settledShipmentTotal = Math.round((bookingAmount + (paymentType === "cod" ? codAmount : 0)) * 100) / 100;
      if (Math.round((paid + due) * 100) !== Math.round(settledShipmentTotal * 100)) throw new ConflictError("Shipment paid, due, booking, and COD amounts do not reconcile");
      if (paymentType === "cod" && (!Number.isFinite(codAmount) || codAmount <= 0)) throw new ConflictError("COD shipment amount is missing or invalid");
      const otherCollection = await CashCollection.findOne({ _id: { $ne: collection._id }, shipment: shipment._id, status: { $in: ["expected", "collected", "remitted", "reconciled"] } }).select("_id").session(session).lean();
      if (otherCollection) throw new ConflictError("Another active collection already exists for this shipment; finance must reconcile the duplicate before collection");
    }
    if (input.customerId && collectionCustomerId !== input.customerId) throw new ConflictError("Collection customer does not match the expected collection");
    if (shipmentCustomerId && collectionCustomerId !== shipmentCustomerId) throw new ConflictError("Collection customer does not match the shipment customer");
    if (paymentType === "cod" && !collectionCustomerId) throw new ConflictError("COD collection has no approved customer account; finance must reconcile it before collection");
    if (collectionCustomerId && !await Customer.exists({ _id: collectionCustomerId }).session(session)) throw new NotFoundError("Customer");

    const oldValue = { status: collection.status, amount: collection.amount, branch: collection.branch };
    const updated = await CashCollection.findOneAndUpdate({ _id: collection._id, branch: branch._id, status: "expected", amount: collection.amount }, { $set: {
      status: "collected", collectedBy: actor.userId, collectedAt: new Date(), paymentMode: input.paymentMode, reference: input.reference, reason: input.reason,
    } }, { new: true, session });
    if (!updated) throw new ConflictError("Collection changed concurrently; no payment or ledger mutation was committed");
    if (shipment) {
      if (paymentType === "cod" && collectionCustomerId) await reduceAccountBalance(collectionCustomerId, "codOutstanding", codAmount, session);
      const settled = await Shipment.findOneAndUpdate({ _id: shipment._id, version: shipment.version,
        "paymentSnapshot.amountDue": due, "paymentSnapshot.amountPaid": paid }, { $set: {
        "paymentSnapshot.amountDue": 0, "paymentSnapshot.amountPaid": Math.round((paid + collection.amount) * 100) / 100,
        "paymentSnapshot.collectionStatus": "collected",
      }, $inc: { version: 1 } }, { new: true, session });
      if (!settled) throw new ConflictError("Shipment payment snapshot changed concurrently; collection was not committed");
      settledShipmentTotal = Number(settled.paymentSnapshot.amountPaid);
    }
    await auditLog(actor, { action: "collection.recorded", entityType: "CashCollection", entityId: String(collection._id), oldValue,
      newValue: { status: updated.status, amount: updated.amount, paymentMode: updated.paymentMode, reference: updated.reference, shipmentAmountPaid: shipment ? settledShipmentTotal : undefined }, reason: input.reason, branchId: input.branchId }, session);
    await notify({ branchId: input.branchId, type: "collection.recorded", title: `Collection ${collection.collectionNumber}`, body: `${input.amount} INR recorded by ${actor.name}.`, entityType: "CashCollection", entityId: String(collection._id) }, session);
    return updated;
  });
}

export async function createRemittance(input: z.infer<typeof remittanceSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.financeManage);
  await activeBranch(input.branchId, actor);
  return withTransaction(async (session) => {
    const ids = [...new Set(input.collectionIds)];
    const collections = await CashCollection.find({ _id: { $in: ids }, branch: input.branchId, status: "collected" }).session(session);
    if (collections.length !== ids.length) throw new ConflictError("Every collection must be collected, unique and belong to the remittance branch");
    if (collections.some((collection) => !isCentAmount(collection.amount))) throw new ConflictError("Every collection must use cent precision before remittance");
    const amount = Math.round(collections.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
    const remittanceNumber = await nextFormattedNumber("YCS-REM", "remittance", session);
    const [remittance] = await Remittance.create([{ remittanceNumber, branch: input.branchId, financeUser: actor.userId, amount, collectionIds: ids, reference: input.reference, notes: input.notes, status: "submitted" }], { session });
    if (!remittance) throw new ConflictError("Remittance could not be created");
    const updated = await CashCollection.updateMany({ _id: { $in: ids }, status: "collected" }, { $set: { status: "remitted", remittance: remittance._id } }, { session });
    if (updated.modifiedCount !== ids.length) throw new ConflictError("Collections changed concurrently");
    await auditLog(actor, { action: "remittance.created", entityType: "Remittance", entityId: String(remittance._id), newValue: { remittanceNumber, amount, collectionCount: ids.length, reference: input.reference }, branchId: input.branchId }, session);
    return remittance;
  });
}

export async function reconcileRemittance(id: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.financeManage);
  return withTransaction(async (session) => {
    const remittance = await Remittance.findById(id).session(session);
    if (!remittance) throw new NotFoundError("Remittance");
    await activeBranch(String(remittance.branch), actor);
    if (remittance.status !== "submitted") throw new ConflictError("Only submitted remittances can be reconciled");
    const updated = await Remittance.findOneAndUpdate({ _id: remittance._id, status: "submitted" }, { $set: { status: "reconciled" } }, { new: true, session });
    if (!updated) throw new ConflictError("Remittance changed concurrently; reconciliation was not committed");
    const collections = await CashCollection.updateMany({ remittance: remittance._id, status: "remitted" }, { $set: { status: "reconciled" } }, { session });
    if (collections.modifiedCount !== updated.collectionIds.length) throw new ConflictError("Remittance collections changed concurrently; reconciliation was not committed");
    await auditLog(actor, { action: "remittance.reconciled", entityType: "Remittance", entityId: id, oldValue: { status: "submitted" }, newValue: { status: "reconciled" }, reason, branchId: String(remittance.branch) }, session);
    return updated;
  });
}

export async function createInvoice(input: z.infer<typeof invoiceCreateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.invoiceManage);
  const settings = await getSettings();
  if (!settings.invoicing.enabled) throw new ForbiddenError("Invoicing is disabled in Settings");
  const customer = await Customer.findOne({ _id: input.customerId, archivedAt: { $exists: false } }).lean();
  if (!customer) throw new NotFoundError("Customer");
  await activeBranch(String(customer.homeBranch), actor);
  return withTransaction(async (session) => {
    const shipments = await Shipment.find({ _id: { $in: input.shipmentIds }, "customerAccountSnapshot.customerId": input.customerId, "paymentSnapshot.paymentType": "credit", invoice: null, currentStatus: { $ne: "cancelled" } }).session(session);
    if (shipments.length !== new Set(input.shipmentIds).size) throw new ConflictError("Every shipment must be an uncancelled credit shipment belonging to the customer without an invoice");
    const existingCollection = await CashCollection.findOne({ shipment: { $in: shipments.map((shipment) => shipment._id) }, status: { $ne: "cancelled" } }).select("_id").session(session).lean();
    if (existingCollection) throw new ConflictError("A selected shipment already has a collection record; reconcile it before invoicing to prevent duplicate settlement");
    const issueDate = new Date(`${input.issueDate}T00:00:00+05:30`);
    const period = invoicePeriod(input.issueDate, settings.invoicing.financialYearBased);
    const sequence = await nextSequence(period.sequenceKey, session);
    const invoiceNumber = formatSequentialNumber(settings.invoicing.prefix, sequence, period.financialYearStart);
    const taxRate = settings.invoicing.defaultTaxRate;
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new ConflictError("Configured invoice tax rate is invalid");
    const lines = shipments.map((shipment) => {
      const unitPrice = Number(shipment.pricingSnapshot.total ?? 0);
      if (!isCentAmount(unitPrice) || unitPrice < 0) throw new ConflictError(`Shipment ${shipment.awbNumber} has an invalid sub-cent or negative booking total`);
      const taxAmount = Math.round(unitPrice * taxRate) / 100;
      return { shipment, unitPrice, taxAmount, total: Math.round((unitPrice + taxAmount) * 100) / 100 };
    });
    const subtotal = Math.round(lines.reduce((sum, line) => sum + line.unitPrice, 0) * 100) / 100;
    const taxTotal = Math.round(lines.reduce((sum, line) => sum + line.taxAmount, 0) * 100) / 100;
    const total = Math.round((subtotal + taxTotal) * 100) / 100;
    // Booking reserves the courier charge. Add only the invoiced tax to the same
    // credit ledger; invoice payments below then settle the complete invoice once.
    await changeAccountBalance(input.customerId, "outstandingBalance", taxTotal, session);
    const [invoice] = await Invoice.create([{ invoiceNumber, customer: customer._id, shipmentIds: shipments.map((shipment) => shipment._id), subtotal, taxTotal, discountTotal: 0,
      total, amountPaid: 0, balance: total, status: "issued", issueDate, dueDate: new Date(`${input.dueDate}T00:00:00+05:30`),
      gstSnapshot: { taxLabel: settings.invoicing.taxLabel, taxRate, companyGstNumber: settings.company.gstNumber, customerGstNumber: customer.gstNumber, currency: "INR", notes: input.notes ?? settings.invoicing.invoiceNotes }, createdBy: actor.userId }], { session });
    if (!invoice) throw new ConflictError("Invoice could not be created");
    await InvoiceItem.create(lines.map((line) => ({ invoice: invoice._id, shipment: line.shipment._id, description: `Courier charges ${line.shipment.awbNumber}`, quantity: 1,
      unitPrice: line.unitPrice, taxRate, taxAmount: line.taxAmount, total: line.total })), { session });
    const updated = await Shipment.updateMany({ _id: { $in: shipments.map((shipment) => shipment._id) }, invoice: null, currentStatus: { $ne: "cancelled" } }, { $set: { invoice: invoice._id }, $inc: { version: 1 } }, { session });
    if (updated.modifiedCount !== shipments.length) throw new ConflictError("A shipment was invoiced concurrently");
    await auditLog(actor, { action: "invoice.issued", entityType: "Invoice", entityId: String(invoice._id), newValue: { invoiceNumber, customer: customer.customerCode, subtotal, taxTotal, total, shipmentCount: shipments.length }, branchId: String(customer.homeBranch) }, session);
    return invoice;
  });
}

export async function recordInvoicePayment(input: z.infer<typeof invoicePaymentSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.financeManage);
  if (!isCentAmount(input.amount)) throw new ValidationError("Invoice payment must use at most two decimal places");
  if (input.paymentMode !== "cash" && (!input.reference || input.reference.trim().length < 3)) throw new ValidationError("A reference is required for UPI or bank invoice payment");
  await activeBranch(input.branchId, actor);
  return withTransaction(async (session) => {
    const invoice = await Invoice.findById(input.invoiceId).session(session);
    if (!invoice) throw new NotFoundError("Invoice");
    const customer = await Customer.findById(invoice.customer).session(session).lean();
    if (!customer) throw new NotFoundError("Customer");
    if (String(customer.homeBranch) !== input.branchId) throw new ForbiddenError("Invoice payments must be recorded at the customer's home branch");
    if (!["issued", "partially_paid", "overdue"].includes(invoice.status)) throw new ConflictError("Invoice is not open for payment");
    if (![invoice.balance, invoice.amountPaid, invoice.total].every(isCentAmount) || toCents(invoice.balance + invoice.amountPaid) !== toCents(invoice.total)) {
      throw new ConflictError("Invoice balance, payments, and total do not reconcile at cent precision");
    }
    if (input.amount > invoice.balance) throw new ConflictError("Payment exceeds invoice balance");
    const oldValue = { balance: invoice.balance, amountPaid: invoice.amountPaid, status: invoice.status, version: invoice.version };
    // Settle the customer ledger and invoice in the same transaction. The version
    // and balance predicates prevent two concurrent payments overpaying an invoice.
    await reduceAccountBalance(String(invoice.customer), "outstandingBalance", input.amount, session);
    const balance = Math.round((invoice.balance - input.amount) * 100) / 100;
    const amountPaid = Math.round((invoice.amountPaid + input.amount) * 100) / 100;
    const updatedInvoice = await Invoice.findOneAndUpdate(
      { _id: invoice._id, version: invoice.version, balance: invoice.balance, status: { $in: ["issued", "partially_paid", "overdue"] } },
      { $set: { balance, amountPaid, status: balance === 0 ? "paid" : "partially_paid" }, $inc: { version: 1 } }, { new: true, session },
    );
    if (!updatedInvoice) throw new ConflictError("Invoice changed concurrently; payment was not committed");
    const collectionNumber = await nextFormattedNumber("YCS-COL", "collection", session);
    const [collection] = await CashCollection.create([{ collectionNumber, customer: invoice.customer, invoice: invoice._id, branch: input.branchId, amount: input.amount,
      paymentMode: input.paymentMode, status: "collected", collectedBy: actor.userId, collectedAt: new Date(), reference: input.reference, reason: input.reason }], { session });
    await auditLog(actor, { action: "invoice.payment_recorded", entityType: "Invoice", entityId: String(invoice._id), oldValue,
      newValue: { balance, amountPaid, status: updatedInvoice.status, collectionId: String(collection?._id) }, reason: input.reason, branchId: input.branchId }, session);
    return { invoice: updatedInvoice, collection };
  });
}

export async function adjustInvoice(id: string, status: "cancelled" | "credit_note", reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.invoiceManage);
  return withTransaction(async (session) => {
    const invoice = await Invoice.findById(id).session(session);
    if (!invoice) throw new NotFoundError("Invoice");
    const customer = await Customer.findById(invoice.customer).session(session).lean();
    if (!customer) throw new NotFoundError("Customer");
    await activeBranch(String(customer.homeBranch), actor);
    if (["cancelled", "credit_note"].includes(invoice.status)) throw new ConflictError("Invoice is already closed by an adjustment");
    if (invoice.amountPaid > 0) throw new ConflictError("Paid or partially paid invoices require a separate accounting reversal; no automatic reversal was attempted");
    const oldValue = { status: invoice.status, balance: invoice.balance, amountPaid: invoice.amountPaid, version: invoice.version };
    if (![invoice.balance, invoice.amountPaid, invoice.total, invoice.subtotal, invoice.taxTotal, invoice.discountTotal].every(isCentAmount) ||
      toCents(invoice.balance + invoice.amountPaid) !== toCents(invoice.total) || toCents(invoice.subtotal + invoice.taxTotal - invoice.discountTotal) !== toCents(invoice.total)) {
      throw new ConflictError("Invoice balances, charges, tax, discount, and payments do not reconcile at cent precision");
    }
    const shipmentIds = [...new Set(invoice.shipmentIds.map(String))];
    const linked = await Shipment.countDocuments({ _id: { $in: shipmentIds }, invoice: invoice._id }).session(session);
    if (linked !== shipmentIds.length) throw new ConflictError("Invoice shipment links do not reconcile; manual finance review is required");
    // Cancellation removes an erroneous invoice but preserves the booking's
    // subtotal reservation for correct re-invoicing; only invoice-added tax is
    // reversed. A credit note reverses the full charge and retains shipment links
    // so the same charge can never be invoiced again.
    const reversal = status === "cancelled" ? invoice.taxTotal : invoice.balance;
    await reduceAccountBalance(String(invoice.customer), "outstandingBalance", reversal, session);
    const updated = await Invoice.findOneAndUpdate({ _id: invoice._id, version: invoice.version, amountPaid: 0, balance: invoice.balance },
      { $set: { status, balance: 0, cancelledReason: reason }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("Invoice changed concurrently; adjustment was not committed");
    if (status === "cancelled") {
      const unlinked = await Shipment.updateMany({ _id: { $in: shipmentIds }, invoice: invoice._id }, { $unset: { invoice: "" }, $inc: { version: 1 } }, { session });
      if (unlinked.modifiedCount !== shipmentIds.length) throw new ConflictError("Shipment invoice links changed concurrently; adjustment was not committed");
    }
    await auditLog(actor, { action: `invoice.${status}`, entityType: "Invoice", entityId: id, oldValue,
      newValue: { status, balance: 0, reversedCredit: reversal, remainingUninvoicedSubtotal: status === "cancelled" ? invoice.subtotal : 0 }, reason, branchId: String(customer.homeBranch) }, session);
    return updated;
  });
}
