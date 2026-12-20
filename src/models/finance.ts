import { Schema, Types } from "mongoose";
import { appendOnly, getModel, schemaOptions } from "@/models/helpers";

export interface ICashCollection {
  collectionNumber: string; shipment?: Types.ObjectId; customer?: Types.ObjectId; branch: Types.ObjectId; amount: number;
  paymentMode: "cash" | "upi_manual" | "bank_manual"; status: "expected" | "collected" | "remitted" | "reconciled" | "cancelled";
  collectedBy?: Types.ObjectId; collectedAt?: Date; remittance?: Types.ObjectId; invoice?: Types.ObjectId; reference?: string; reason?: string; createdAt: Date; updatedAt: Date;
}
const CashCollectionSchema = new Schema<ICashCollection>({
  collectionNumber: { type: String, required: true, unique: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment", index: true }, customer: { type: Schema.Types.ObjectId, ref: "Customer", index: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  amount: { type: Number, required: true, min: 0.01 }, paymentMode: { type: String, enum: ["cash", "upi_manual", "bank_manual"], required: true }, status: { type: String, enum: ["expected", "collected", "remitted", "reconciled", "cancelled"], default: "expected", index: true },
  collectedBy: { type: Schema.Types.ObjectId, ref: "User" }, collectedAt: Date, invoice: { type: Schema.Types.ObjectId, ref: "Invoice" }, reference: String, remittance: { type: Schema.Types.ObjectId, ref: "Remittance" }, reason: String,
}, schemaOptions);
CashCollectionSchema.index({ branch: 1, status: 1, createdAt: -1 });

export interface IRemittance {
  remittanceNumber: string; branch: Types.ObjectId; financeUser: Types.ObjectId; amount: number; collectionIds: Types.ObjectId[];
  reference: string; status: "submitted" | "reconciled" | "rejected"; notes?: string; createdAt: Date; updatedAt: Date;
}
const RemittanceSchema = new Schema<IRemittance>({
  remittanceNumber: { type: String, required: true, unique: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, financeUser: { type: Schema.Types.ObjectId, ref: "User", required: true }, amount: { type: Number, required: true, min: 0.01 },
  collectionIds: [{ type: Schema.Types.ObjectId, ref: "CashCollection" }], reference: { type: String, required: true }, status: { type: String, enum: ["submitted", "reconciled", "rejected"], default: "submitted", index: true }, notes: String,
}, schemaOptions);
RemittanceSchema.index({ branch: 1, status: 1, createdAt: -1 });

export interface IInvoice {
  invoiceNumber: string; customer: Types.ObjectId; shipmentIds: Types.ObjectId[]; subtotal: number; taxTotal: number; discountTotal: number;
  total: number; amountPaid: number; balance: number; status: "draft" | "issued" | "paid" | "partially_paid" | "overdue" | "cancelled" | "credit_note";
  issueDate: Date; dueDate: Date; version: number; gstSnapshot: Record<string, unknown>; createdBy: Types.ObjectId; cancelledReason?: string; createdAt: Date; updatedAt: Date;
}
const InvoiceSchema = new Schema<IInvoice>({
  invoiceNumber: { type: String, required: true, unique: true, immutable: true }, customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true }, shipmentIds: [{ type: Schema.Types.ObjectId, ref: "Shipment" }],
  subtotal: { type: Number, required: true, min: 0 }, taxTotal: { type: Number, required: true, min: 0 }, discountTotal: { type: Number, required: true, min: 0 }, total: { type: Number, required: true, min: 0 }, amountPaid: { type: Number, default: 0, min: 0 }, balance: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ["draft", "issued", "paid", "partially_paid", "overdue", "cancelled", "credit_note"], default: "draft", index: true }, version: { type: Number, default: 0, min: 0 }, issueDate: { type: Date, required: true }, dueDate: { type: Date, required: true }, gstSnapshot: { type: Schema.Types.Mixed, required: true, immutable: true }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, cancelledReason: String,
}, schemaOptions);
InvoiceSchema.index({ customer: 1, issueDate: -1 });
InvoiceSchema.index({ status: 1, dueDate: 1 });

export interface IInvoiceItem {
  invoice: Types.ObjectId; shipment?: Types.ObjectId; description: string; quantity: number; unitPrice: number; taxRate: number; taxAmount: number; total: number;
}
const InvoiceItemSchema = new Schema<IInvoiceItem>({
  invoice: { type: Schema.Types.ObjectId, ref: "Invoice", required: true, index: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment" }, description: { type: String, required: true }, quantity: { type: Number, required: true, min: 0.01 },
  unitPrice: { type: Number, required: true, min: 0 }, taxRate: { type: Number, required: true, min: 0, max: 100 }, taxAmount: { type: Number, required: true, min: 0 }, total: { type: Number, required: true, min: 0 },
}, schemaOptions);
appendOnly(InvoiceItemSchema);

export const CashCollection = getModel<ICashCollection>("CashCollection", CashCollectionSchema);
export const Remittance = getModel<IRemittance>("Remittance", RemittanceSchema);
export const Invoice = getModel<IInvoice>("Invoice", InvoiceSchema);
export const InvoiceItem = getModel<IInvoiceItem>("InvoiceItem", InvoiceItemSchema);
