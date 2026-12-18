import type { ClientSession } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/types/domain";

type MockQuery<T> = Promise<T> & { session(): MockQuery<T>; select(): MockQuery<T>; lean(): MockQuery<T> };
function query<T>(value: T): MockQuery<T> {
  const result = Promise.resolve(value) as MockQuery<T>;
  result.session = () => result;
  result.select = () => result;
  result.lean = () => result;
  return result;
}

const mocks = vi.hoisted(() => ({
  session: { id: "transaction" }, withTransaction: vi.fn(),
  branchFindOne: vi.fn(), customerFindOne: vi.fn(), customerFindById: vi.fn(),
  shipmentFind: vi.fn(), shipmentUpdateMany: vi.fn(), shipmentCount: vi.fn(),
  collectionFindOne: vi.fn(), collectionCreate: vi.fn(),
  invoiceFindById: vi.fn(), invoiceCreate: vi.fn(), invoiceUpdate: vi.fn(), invoiceItemCreate: vi.fn(),
  nextSequence: vi.fn(), formatNumber: vi.fn(), nextFormattedNumber: vi.fn(), getSettings: vi.fn(),
  changeBalance: vi.fn(), reduceBalance: vi.fn(), auditLog: vi.fn(), notify: vi.fn(),
}));

vi.mock("@/lib/db/transaction", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("@/lib/permissions", () => ({ assertPermission: vi.fn(), PERMISSIONS: { financeManage: "finance.manage", invoiceManage: "invoice.manage" } }));
vi.mock("@/lib/auth/scope", () => ({ assertBranchAccess: vi.fn() }));
vi.mock("@/lib/security/audit", () => ({ auditLog: mocks.auditLog, notify: mocks.notify }));
vi.mock("@/lib/domain/ledger", () => ({ changeAccountBalance: mocks.changeBalance, reduceAccountBalance: mocks.reduceBalance }));
vi.mock("@/lib/domain/numbers", () => ({ nextSequence: mocks.nextSequence, formatSequentialNumber: mocks.formatNumber, nextFormattedNumber: mocks.nextFormattedNumber }));
vi.mock("@/lib/domain/settings", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/models/core", () => ({
  Branch: { findOne: mocks.branchFindOne },
  Customer: { findOne: mocks.customerFindOne, findById: mocks.customerFindById, exists: vi.fn() },
}));
vi.mock("@/models/operations", () => ({
  Shipment: { find: mocks.shipmentFind, updateMany: mocks.shipmentUpdateMany, countDocuments: mocks.shipmentCount, findById: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock("@/models/finance", () => ({
  CashCollection: { findOne: mocks.collectionFindOne, create: mocks.collectionCreate, findOneAndUpdate: vi.fn() },
  Invoice: { findById: mocks.invoiceFindById, create: mocks.invoiceCreate, findOneAndUpdate: mocks.invoiceUpdate },
  InvoiceItem: { create: mocks.invoiceItemCreate }, Remittance: {},
}));

import { adjustInvoice, createInvoice, recordInvoicePayment } from "@/lib/domain/finance";

const ids = {
  branch: "64b000000000000000000001", customer: "64b000000000000000000004",
  user: "64b000000000000000000005", invoice: "64b000000000000000000006",
  shipment1: "64b000000000000000000007", shipment2: "64b000000000000000000008",
  collection: "64b000000000000000000009",
};
const actor = { userId: ids.user, name: "Finance User", role: "super_admin", branchIds: [], regionIds: [] } as unknown as ActorContext;
const session = mocks.session as unknown as ClientSession;
const branch = { _id: ids.branch, active: true, name: "Home" };
const customer = { _id: ids.customer, homeBranch: ids.branch, customerCode: "CUST-1", name: "Customer", gstNumber: "GST-CUSTOMER" };
const shipments = [
  { _id: ids.shipment1, awbNumber: "YCS-2026-00000001", version: 0, invoice: null, currentStatus: "delivered", pricingSnapshot: { total: 100 }, paymentSnapshot: { paymentType: "credit" }, customerAccountSnapshot: { customerId: ids.customer } },
  { _id: ids.shipment2, awbNumber: "YCS-2026-00000002", version: 0, invoice: null, currentStatus: "delivered", pricingSnapshot: { total: 200 }, paymentSnapshot: { paymentType: "credit" }, customerAccountSnapshot: { customerId: ids.customer } },
];
const invoice = {
  _id: ids.invoice, invoiceNumber: "YCS-INV-0007", customer: ids.customer, shipmentIds: [ids.shipment1, ids.shipment2],
  subtotal: 300, taxTotal: 54, discountTotal: 0, total: 354, amountPaid: 0, balance: 354,
  status: "issued", version: 4,
};

function useOpenInvoice(overrides: Record<string, unknown> = {}) {
  const value = { ...invoice, ...overrides };
  mocks.invoiceFindById.mockReturnValue(query(value));
  mocks.customerFindById.mockReturnValue(query(customer));
  mocks.shipmentCount.mockReturnValue(query(2));
  mocks.invoiceUpdate.mockImplementation((_filter: unknown, update: { $set: Record<string, unknown> }) => Promise.resolve({ ...value, ...update.$set, version: value.version + 1 }));
  return value;
}

describe("invoice workflows", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.withTransaction.mockImplementation(async (work: (value: ClientSession) => Promise<unknown>) => work(session));
    mocks.branchFindOne.mockReturnValue(query(branch));
    mocks.customerFindOne.mockReturnValue(query(customer));
    mocks.customerFindById.mockReturnValue(query(customer));
    mocks.shipmentFind.mockReturnValue(query(shipments));
    mocks.collectionFindOne.mockReturnValue(query(null));
    mocks.nextSequence.mockResolvedValue(7);
    mocks.formatNumber.mockReturnValue("YCS-INV-0007");
    mocks.nextFormattedNumber.mockResolvedValue("YCS-COL-0001");
    mocks.getSettings.mockResolvedValue({
      invoicing: { enabled: true, financialYearBased: true, prefix: "YCS-INV", defaultTaxRate: 18, taxLabel: "GST", invoiceNotes: "Notes" },
      company: { gstNumber: "GST-COMPANY" },
    });
    mocks.changeBalance.mockResolvedValue(undefined);
    mocks.reduceBalance.mockResolvedValue(undefined);
    mocks.auditLog.mockResolvedValue(undefined);
    mocks.notify.mockResolvedValue(undefined);
    mocks.invoiceCreate.mockImplementation((values: Record<string, unknown>[]) => Promise.resolve(values.map((value) => ({ ...value, _id: ids.invoice, version: 0 }))));
    mocks.invoiceItemCreate.mockResolvedValue([]);
    mocks.shipmentUpdateMany.mockResolvedValue({ modifiedCount: 2 });
    mocks.collectionCreate.mockImplementation((values: Record<string, unknown>[]) => Promise.resolve(values.map((value) => ({ ...value, _id: ids.collection }))));
  });

  it("creates one multi-shipment invoice, reserves only added tax, and versions every shipment link", async () => {
    const result = await createInvoice({ customerId: ids.customer, shipmentIds: [ids.shipment1, ids.shipment2], issueDate: "2026-01-01", dueDate: "2026-01-31", notes: "January" }, actor);

    expect(result.total).toBe(354);
    expect(result.taxTotal).toBe(54);
    expect(mocks.nextSequence).toHaveBeenCalledWith("invoice:fy:2025", session);
    expect(mocks.formatNumber).toHaveBeenCalledWith("YCS-INV", 7, 2025);
    expect(mocks.changeBalance).toHaveBeenCalledWith(ids.customer, "outstandingBalance", 54, session);
    expect(mocks.invoiceItemCreate).toHaveBeenCalledTimes(1);
    expect(mocks.shipmentUpdateMany).toHaveBeenCalledWith(
      { _id: { $in: [ids.shipment1, ids.shipment2] }, invoice: null, currentStatus: { $ne: "cancelled" } },
      { $set: { invoice: ids.invoice }, $inc: { version: 1 } },
      { session },
    );
  });

  it("records a payment against the invoice version and creates one matching collection", async () => {
    useOpenInvoice();
    const result = await recordInvoicePayment({ invoiceId: ids.invoice, branchId: ids.branch, amount: 54, paymentMode: "bank_manual", reference: "BANK-123", reason: "Invoice settlement" }, actor);

    expect(mocks.reduceBalance).toHaveBeenCalledWith(ids.customer, "outstandingBalance", 54, session);
    expect(mocks.invoiceUpdate).toHaveBeenCalledWith(
      { _id: ids.invoice, version: 4, balance: 354, status: { $in: ["issued", "partially_paid", "overdue"] } },
      { $set: { balance: 300, amountPaid: 54, status: "partially_paid" }, $inc: { version: 1 } },
      { new: true, session },
    );
    expect(mocks.collectionCreate).toHaveBeenCalledWith([expect.objectContaining({ invoice: ids.invoice, amount: 54, status: "collected", reference: "BANK-123" })], { session });
    expect(result.invoice.balance).toBe(300);
  });

  it("rejects sub-cent payments before opening a transaction", async () => {
    await expect(recordInvoicePayment({ invoiceId: ids.invoice, branchId: ids.branch, amount: 1.001, paymentMode: "cash", reference: "CASH", reason: "Invoice settlement" }, actor)).rejects.toThrow(/two decimal places/i);
    expect(mocks.withTransaction).not.toHaveBeenCalled();
    expect(mocks.reduceBalance).not.toHaveBeenCalled();
  });

  it("cancellation reverses only invoice-added tax and unlinks shipments for correct re-invoicing", async () => {
    useOpenInvoice();
    const result = await adjustInvoice(ids.invoice, "cancelled", "Issued with wrong tax period", actor);

    expect(mocks.reduceBalance).toHaveBeenCalledWith(ids.customer, "outstandingBalance", 54, session);
    expect(mocks.shipmentUpdateMany).toHaveBeenCalledWith(
      { _id: { $in: [ids.shipment1, ids.shipment2] }, invoice: ids.invoice },
      { $unset: { invoice: "" }, $inc: { version: 1 } },
      { session },
    );
    expect(result.status).toBe("cancelled");
    expect(result.balance).toBe(0);
  });

  it("a credit note reverses the full unpaid charge and retains shipment links", async () => {
    useOpenInvoice();
    const result = await adjustInvoice(ids.invoice, "credit_note", "Customer charge revoked", actor);

    expect(mocks.reduceBalance).toHaveBeenCalledWith(ids.customer, "outstandingBalance", 354, session);
    expect(mocks.shipmentUpdateMany).not.toHaveBeenCalled();
    expect(result.status).toBe("credit_note");
  });

  it("does not automatically adjust an invoice with payments", async () => {
    useOpenInvoice({ amountPaid: 54, balance: 300 });
    await expect(adjustInvoice(ids.invoice, "credit_note", "Customer charge revoked", actor)).rejects.toThrow(/separate accounting reversal/i);
    expect(mocks.reduceBalance).not.toHaveBeenCalled();
    expect(mocks.invoiceUpdate).not.toHaveBeenCalled();
    expect(mocks.shipmentUpdateMany).not.toHaveBeenCalled();
  });
});
