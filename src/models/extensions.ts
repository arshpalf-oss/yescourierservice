import { Schema, Types } from "mongoose";
import { appendOnly, getModel, schemaOptions } from "@/models/helpers";

type Id = Types.ObjectId;
interface Timestamps { createdAt: Date; updatedAt: Date }
interface ArchiveFields { active: boolean; archivedAt?: Date }

export interface IPincodeServiceability extends Timestamps, ArchiveFields {
  pinCode: string; branch: Id; areaCode: string; areaName: string; serviceTypes: string[]; codAvailable: boolean; pickupAvailable: boolean;
  deliveryDays: number; remarks?: string; createdBy: Id; updatedBy?: Id;
}
const PincodeServiceabilitySchema = new Schema<IPincodeServiceability>({
  pinCode: { type: String, required: true, match: /^\d{6}$/, index: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  areaCode: { type: String, required: true, uppercase: true, trim: true }, areaName: { type: String, required: true, trim: true, maxlength: 160 },
  serviceTypes: [{ type: String, trim: true, maxlength: 50 }], codAvailable: { type: Boolean, default: false }, pickupAvailable: { type: Boolean, default: false },
  deliveryDays: { type: Number, min: 0, max: 365, default: 1 }, remarks: { type: String, maxlength: 1000 },
  active: { type: Boolean, default: true, index: true }, archivedAt: Date, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, schemaOptions);
PincodeServiceabilitySchema.index({ pinCode: 1, branch: 1, areaCode: 1 }, { unique: true, partialFilterExpression: { archivedAt: { $exists: false } } });

export interface IDeliveryArea extends Timestamps, ArchiveFields {
  areaCode: string; name: string; branch: Id; pinCode: string; city: string; state: string; zone?: string; serviceTypes: string[]; deliveryDays: number;
  codAvailable: boolean; pickupAvailable: boolean; remarks?: string; createdBy: Id; updatedBy?: Id;
}
const DeliveryAreaSchema = new Schema<IDeliveryArea>({
  areaCode: { type: String, required: true, uppercase: true, trim: true }, name: { type: String, required: true, trim: true, maxlength: 160 },
  branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, pinCode: { type: String, required: true, match: /^\d{6}$/, index: true },
  city: { type: String, required: true, trim: true, index: true }, state: { type: String, required: true, trim: true, index: true }, zone: { type: String, trim: true, maxlength: 100 }, serviceTypes: [{ type: String, trim: true, maxlength: 50 }],
  deliveryDays: { type: Number, min: 0, max: 365, default: 1 }, codAvailable: { type: Boolean, default: false }, pickupAvailable: { type: Boolean, default: false },
  remarks: { type: String, maxlength: 1000 }, active: { type: Boolean, default: true, index: true }, archivedAt: Date,
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, schemaOptions);
DeliveryAreaSchema.index({ areaCode: 1 }, { unique: true, partialFilterExpression: { archivedAt: { $exists: false } } });
DeliveryAreaSchema.index({ branch: 1, pinCode: 1, active: 1 });

export interface IEmployee extends Timestamps, ArchiveFields {
  employeeCode: string; user?: Id; name: string; mobile: string; email?: string; designation: string; department?: string; employmentType: string;
  address?: string; emergencyContactName?: string; emergencyContactMobile?: string; branch: Id; region?: Id; joiningDate?: Date; exitDate?: Date; notes?: string; createdBy: Id; updatedBy?: Id;
}
const EmployeeSchema = new Schema<IEmployee>({
  employeeCode: { type: String, required: true, uppercase: true, trim: true }, user: { type: Schema.Types.ObjectId, ref: "User" },
  name: { type: String, required: true, trim: true, maxlength: 120 }, mobile: { type: String, required: true, trim: true, maxlength: 20 },
  email: { type: String, trim: true, lowercase: true, maxlength: 160 }, designation: { type: String, required: true, trim: true, maxlength: 100 }, department: { type: String, trim: true, maxlength: 100 },
  address: { type: String, trim: true, maxlength: 500 }, emergencyContactName: { type: String, trim: true, maxlength: 120 }, emergencyContactMobile: { type: String, trim: true, maxlength: 20 },
  employmentType: { type: String, required: true, enum: ["permanent", "contract", "temporary", "partner"], default: "permanent" },
  branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, region: { type: Schema.Types.ObjectId, ref: "Region" },
  joiningDate: Date, exitDate: Date, notes: { type: String, maxlength: 2000 }, active: { type: Boolean, default: true, index: true }, archivedAt: Date,
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, schemaOptions);
EmployeeSchema.index({ employeeCode: 1 }, { unique: true, partialFilterExpression: { archivedAt: { $exists: false } } });
EmployeeSchema.index({ branch: 1, active: 1, name: 1 });

export interface ILedgerEntry extends Timestamps {
  entryNumber: string; branch: Id; customer?: Id; shipment?: Id; invoice?: Id; collection?: Id; entryType: string; direction: "debit" | "credit";
  amount: number; balanceAfter?: number; balanceField: "outstandingBalance" | "codOutstanding"; entryDate: Date; reference?: string; reason: string; sourceType?: string; sourceId?: string;
  createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string;
}
const LedgerEntrySchema = new Schema<ILedgerEntry>({
  entryNumber: { type: String, required: true, unique: true, immutable: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  customer: { type: Schema.Types.ObjectId, ref: "Customer", index: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment" }, invoice: { type: Schema.Types.ObjectId, ref: "Invoice" }, collection: { type: Schema.Types.ObjectId, ref: "CashCollection" },
  entryType: { type: String, required: true, enum: ["invoice", "payment", "credit_note", "manual_debit", "manual_credit", "cod", "cash", "adjustment"], index: true },
  direction: { type: String, required: true, enum: ["debit", "credit"] }, amount: { type: Number, required: true, min: 0 }, balanceAfter: Number, balanceField: { type: String, required: true, enum: ["outstandingBalance", "codOutstanding"], default: "outstandingBalance" },
  entryDate: { type: Date, required: true, index: true }, reference: { type: String, maxlength: 150 }, reason: { type: String, required: true, maxlength: 1000 },
  sourceType: String, sourceId: String, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String,
}, schemaOptions);
LedgerEntrySchema.index({ customer: 1, entryDate: -1 }); LedgerEntrySchema.index({ branch: 1, entryDate: -1 }); LedgerEntrySchema.index({ shipment: 1, entryType: 1 });
appendOnly(LedgerEntrySchema);

export interface ICashBookEntry extends Timestamps {
  entryNumber: string; branch: Id; entryType: "receipt" | "payment"; amount: number; paymentMode: string; reference?: string;
  reason: string; collection?: Id; entryDate: Date; createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string;
}
const CashBookEntrySchema = new Schema<ICashBookEntry>({
  entryNumber: { type: String, required: true, unique: true, immutable: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  entryType: { type: String, required: true, enum: ["receipt", "payment"] }, amount: { type: Number, required: true, min: 0 }, paymentMode: { type: String, required: true, enum: ["cash", "upi_manual", "bank_manual"] },
  reference: String, reason: { type: String, required: true, maxlength: 1000 }, collection: { type: Schema.Types.ObjectId, ref: "CashCollection" }, entryDate: { type: Date, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String,
}, schemaOptions);
CashBookEntrySchema.index({ branch: 1, entryDate: -1 });
CashBookEntrySchema.index({ collection: 1 }, { unique: true, partialFilterExpression: { collection: { $exists: true } } });
appendOnly(CashBookEntrySchema);

export interface ILoadIntimation extends Timestamps {
  intimationNumber: string; manifest?: Id; origin: Id; destination: Id; vehicleRegistration?: string; vehicleType?: string; transporterName?: string; lrNumber?: string; lrDate?: Date; sealNumber?: string; driverName?: string; driverPhone?: string;
  expectedDeparture?: Date; expectedArrival?: Date; actualDeparture?: Date; actualArrival?: Date; status: "draft" | "submitted" | "acknowledged" | "shared" | "departed" | "arrived" | "closed" | "cancelled";
  notes?: string; createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string; version: number; history: { status: string; at: Date; actor: Id; note?: string }[];
}
const LoadIntimationSchema = new Schema<ILoadIntimation>({
  intimationNumber: { type: String, required: true, unique: true, immutable: true }, manifest: { type: Schema.Types.ObjectId, ref: "Manifest" },
  origin: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, destination: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  vehicleRegistration: { type: String, uppercase: true, trim: true, maxlength: 40 }, vehicleType: { type: String, trim: true, maxlength: 50 }, transporterName: { type: String, trim: true, maxlength: 160 },
  lrNumber: { type: String, trim: true, maxlength: 80 }, lrDate: Date, sealNumber: { type: String, trim: true, maxlength: 80 }, driverName: { type: String, trim: true, maxlength: 120 }, driverPhone: { type: String, trim: true, maxlength: 20 },
  expectedDeparture: Date, expectedArrival: Date, actualDeparture: Date, actualArrival: Date, status: { type: String, enum: ["draft", "submitted", "acknowledged", "shared", "departed", "arrived", "closed", "cancelled"], default: "draft", index: true },
  notes: { type: String, maxlength: 2000 }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String, version: { type: Number, default: 0 },
  history: [{ status: String, at: { type: Date, default: Date.now }, actor: { type: Schema.Types.ObjectId, ref: "User" }, note: String }],
}, schemaOptions);
LoadIntimationSchema.index({ origin: 1, destination: 1, status: 1, createdAt: -1 });

export interface IHouseholdGoodsBooking extends Timestamps {
  bookingNumber: string; shipment?: Id; customerName: string; customerMobile: string; customerEmail?: string; origin: Id; destination: Id; pickupAddress?: string; deliveryAddress?: string; pickupDate?: Date; deliveryDate?: Date;
  inventory: { description: string; quantity: number; declaredValue: number }[]; packingRequired: boolean; storageRequired: boolean; insuranceRequired: boolean; specialInstructions?: string;
  status: "draft" | "confirmed" | "in_transit" | "delivered" | "cancelled"; quotedAmount: number; configurationSnapshot: Record<string, unknown>;
  createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string; version: number;
}
const HouseholdGoodsBookingSchema = new Schema<IHouseholdGoodsBooking>({
  bookingNumber: { type: String, required: true, unique: true, immutable: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment", unique: true, sparse: true },
  customerName: { type: String, required: true, trim: true, maxlength: 120 }, customerMobile: { type: String, required: true, trim: true, maxlength: 20 }, customerEmail: { type: String, trim: true, lowercase: true, maxlength: 160 },
  origin: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, destination: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, pickupAddress: { type: String, trim: true, maxlength: 500 }, deliveryAddress: { type: String, trim: true, maxlength: 500 }, pickupDate: Date, deliveryDate: Date,
  inventory: [{ description: { type: String, required: true, maxlength: 300 }, quantity: { type: Number, required: true, min: 1, max: 10000 }, declaredValue: { type: Number, required: true, min: 0 } }],
  packingRequired: { type: Boolean, default: false }, storageRequired: { type: Boolean, default: false }, insuranceRequired: { type: Boolean, default: false }, specialInstructions: { type: String, maxlength: 2000 },
  status: { type: String, enum: ["draft", "confirmed", "in_transit", "delivered", "cancelled"], default: "draft", index: true }, quotedAmount: { type: Number, required: true, min: 0, default: 0 },
  configurationSnapshot: { type: Schema.Types.Mixed, required: true, default: {} }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String, version: { type: Number, default: 0 },
}, schemaOptions);
HouseholdGoodsBookingSchema.index({ origin: 1, status: 1, createdAt: -1 }); HouseholdGoodsBookingSchema.index({ customerMobile: 1, createdAt: -1 });

export interface IThirdPartyConsent extends Timestamps {
  consentNumber: string; shipment?: Id; branch: Id; customerName: string; customerMobile: string; providerName: string; purpose: string;
  scope: string; grantedByName?: string; grantedAt?: Date; expiresAt?: Date; status: "draft" | "active" | "revoked" | "expired"; revocationReason?: string;
  witnessName?: string; witnessMobile?: string; relationshipToCustomer?: string;
  createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string; history: { action: string; at: Date; actor: Id; reason?: string }[];
}
const ThirdPartyConsentSchema = new Schema<IThirdPartyConsent>({
  consentNumber: { type: String, required: true, unique: true, immutable: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment" }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  customerName: { type: String, required: true, trim: true, maxlength: 120 }, customerMobile: { type: String, required: true, trim: true, maxlength: 20 }, providerName: { type: String, required: true, trim: true, maxlength: 160 },
  purpose: { type: String, required: true, trim: true, maxlength: 500 }, scope: { type: String, required: true, trim: true, maxlength: 1000 }, grantedByName: { type: String, trim: true, maxlength: 120 },
  grantedAt: Date, expiresAt: Date, status: { type: String, enum: ["draft", "active", "revoked", "expired"], default: "active", index: true }, revocationReason: { type: String, maxlength: 1000 },
  witnessName: { type: String, trim: true, maxlength: 120 }, witnessMobile: { type: String, trim: true, maxlength: 20 }, relationshipToCustomer: { type: String, trim: true, maxlength: 120 },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String, history: [{ action: String, at: { type: Date, default: Date.now }, actor: { type: Schema.Types.ObjectId, ref: "User" }, reason: String }],
}, schemaOptions);
ThirdPartyConsentSchema.index({ branch: 1, status: 1, createdAt: -1 }); ThirdPartyConsentSchema.index({ shipment: 1, status: 1 });

export interface IEWayBillRecord extends Timestamps {
  ewayBillNumber: string; shipment?: Id; invoice?: Id; branch: Id; documentNumber?: string; documentType?: string; validFrom: Date; validUntil: Date;
  status: "active" | "generated" | "in_transit" | "delivered" | "expired" | "cancelled"; transporterName?: string; transporterId?: string; vehicleNumber?: string; transportMode?: "road" | "rail" | "air" | "ship";
  consignorGstin?: string; consigneeGstin?: string; placeOfDispatch?: string; placeOfDelivery?: string; distanceKm?: number; declaredValue?: number;
  notes?: string; createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string; version: number; history: { action: string; at: Date; actor: Id; reason?: string }[];
}
const EWayBillRecordSchema = new Schema<IEWayBillRecord>({
  ewayBillNumber: { type: String, required: true, unique: true, immutable: true, index: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment", index: true }, invoice: { type: Schema.Types.ObjectId, ref: "Invoice" },
  branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, documentNumber: { type: String, trim: true, maxlength: 100 }, documentType: { type: String, trim: true, maxlength: 80 }, validFrom: { type: Date, required: true }, validUntil: { type: Date, required: true, index: true },
  status: { type: String, enum: ["active", "generated", "in_transit", "delivered", "expired", "cancelled"], default: "active", index: true }, transporterName: { type: String, trim: true, maxlength: 160 }, transporterId: { type: String, trim: true, maxlength: 80 }, vehicleNumber: { type: String, uppercase: true, trim: true, maxlength: 40 },
  transportMode: { type: String, enum: ["road", "rail", "air", "ship"] }, consignorGstin: { type: String, uppercase: true, trim: true, maxlength: 15 }, consigneeGstin: { type: String, uppercase: true, trim: true, maxlength: 15 }, placeOfDispatch: { type: String, trim: true, maxlength: 160 }, placeOfDelivery: { type: String, trim: true, maxlength: 160 },
  distanceKm: { type: Number, min: 0, max: 100000 }, declaredValue: { type: Number, min: 0 }, notes: { type: String, maxlength: 2000 }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String, version: { type: Number, default: 0 }, history: [{ action: String, at: { type: Date, default: Date.now }, actor: { type: Schema.Types.ObjectId, ref: "User" }, reason: String }],
}, schemaOptions);
EWayBillRecordSchema.index({ branch: 1, status: 1, validUntil: 1 }); EWayBillRecordSchema.index({ validUntil: 1, status: 1 });

export interface IDocumentAttachment extends Timestamps {
  entityType: string; entityId: Id; branch?: Id; kind: string; provider: string; storageKey?: string; originalName: string; mimeType: string;
  sizeBytes: number; sha256?: string; status: "pending" | "available" | "failed" | "disabled"; uploadedBy: Id; failureReason?: string;
}
const DocumentAttachmentSchema = new Schema<IDocumentAttachment>({
  entityType: { type: String, required: true, index: true }, entityId: { type: Schema.Types.ObjectId, required: true, index: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch" },
  kind: { type: String, required: true, enum: ["document", "pod", "signature", "photo", "consent", "other"], index: true }, provider: { type: String, required: true, default: "disabled" }, storageKey: { type: String, maxlength: 500 },
  originalName: { type: String, required: true, trim: true, maxlength: 240 }, mimeType: { type: String, required: true, maxlength: 100 }, sizeBytes: { type: Number, required: true, min: 0, max: 25_000_000 }, sha256: String,
  status: { type: String, enum: ["pending", "available", "failed", "disabled"], default: "disabled", index: true }, uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, failureReason: { type: String, maxlength: 500 },
}, schemaOptions);
DocumentAttachmentSchema.index({ entityType: 1, entityId: 1, createdAt: -1 }); DocumentAttachmentSchema.index({ provider: 1, storageKey: 1 }, { unique: true, sparse: true });

export interface IScanSession extends Timestamps {
  sessionKey: string; actor: Id; branch: Id; mode: string; status: "active" | "paused" | "ended"; startedAt: Date; endedAt?: Date;
  deviceId?: string; totalItems: number; acceptedCount: number; duplicateCount: number; errorCount: number; removedCount: number; version: number; idempotencyKey?: string; idempotencyRequestHash?: string; context?: Record<string, unknown>;
}
const ScanSessionSchema = new Schema<IScanSession>({
  sessionKey: { type: String, required: true, unique: true, immutable: true }, actor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  mode: { type: String, required: true, enum: ["inbound", "bag", "manifest", "receipt", "drs", "handover", "delivery", "booking", "tracking"], index: true },
  status: { type: String, enum: ["active", "paused", "ended"], default: "active", index: true }, startedAt: { type: Date, default: Date.now }, endedAt: Date, deviceId: { type: String, maxlength: 100 },
  idempotencyKey: { type: String, unique: true, sparse: true }, idempotencyRequestHash: String, totalItems: { type: Number, default: 0, min: 0 }, acceptedCount: { type: Number, default: 0, min: 0 }, duplicateCount: { type: Number, default: 0, min: 0 }, errorCount: { type: Number, default: 0, min: 0 }, removedCount: { type: Number, default: 0, min: 0 }, version: { type: Number, default: 0 }, context: { type: Schema.Types.Mixed, default: {} },
}, schemaOptions);
ScanSessionSchema.index({ actor: 1, status: 1, createdAt: -1 }); ScanSessionSchema.index({ branch: 1, mode: 1, createdAt: -1 });

export interface IScanItem extends Timestamps {
  session: Id; sequence: number; code: string; normalizedCode: string; entityType?: string; entityId?: Id; action?: string;
  status: "processing" | "accepted" | "duplicate" | "error" | "removed"; message: string; requestHash: string; idempotencyKey: string;
  result?: Record<string, unknown>; payload?: Record<string, unknown>; removedAt?: Date; removalReason?: string; removedBy?: Id;
  claimToken?: string; processingStartedAt?: Date; processingCompletedAt?: Date; receiptFinalizedAt?: Date; attemptCount: number;
}
const ScanItemSchema = new Schema<IScanItem>({
  session: { type: Schema.Types.ObjectId, ref: "ScanSession", required: true, index: true }, sequence: { type: Number, required: true, min: 1 }, code: { type: String, required: true, maxlength: 80 }, normalizedCode: { type: String, required: true, uppercase: true, index: true },
  entityType: String, entityId: Schema.Types.ObjectId, action: String, status: { type: String, enum: ["processing", "accepted", "duplicate", "error", "removed"], required: true, index: true }, message: { type: String, required: true, maxlength: 1000 },
  requestHash: { type: String, required: true }, idempotencyKey: { type: String, required: true }, result: Schema.Types.Mixed, payload: { type: Schema.Types.Mixed, default: {} }, removedAt: Date, removalReason: { type: String, maxlength: 1000 }, removedBy: { type: Schema.Types.ObjectId, ref: "User" },
  claimToken: { type: String, index: true }, processingStartedAt: Date, processingCompletedAt: Date, receiptFinalizedAt: Date, attemptCount: { type: Number, default: 0, min: 0 },
}, schemaOptions);
ScanItemSchema.index({ session: 1, sequence: 1 }, { unique: true }); ScanItemSchema.index({ session: 1, idempotencyKey: 1 }, { unique: true }); ScanItemSchema.index({ session: 1, normalizedCode: 1, createdAt: -1 });
ScanItemSchema.index({ session: 1, status: 1, processingStartedAt: 1 });

export interface IAppReleaseVersion extends Timestamps {
  version: string; buildNumber: number; channel: "stable" | "beta"; minimumVersion: string; releaseNotes: string; downloadUrl?: string;
  active: boolean; forced: boolean; rolloutPercentage: number; publishedAt: Date; createdBy: Id; idempotencyKey?: string; idempotencyRequestHash?: string;
}
const AppReleaseVersionSchema = new Schema<IAppReleaseVersion>({
  version: { type: String, required: true, unique: true, trim: true, maxlength: 40 }, buildNumber: { type: Number, required: true, min: 1 }, channel: { type: String, enum: ["stable", "beta"], default: "stable", index: true },
  minimumVersion: { type: String, required: true, maxlength: 40 }, releaseNotes: { type: String, required: true, maxlength: 5000 }, downloadUrl: { type: String, maxlength: 500 }, active: { type: Boolean, default: true, index: true }, forced: { type: Boolean, default: false },
  rolloutPercentage: { type: Number, min: 0, max: 100, default: 100 }, publishedAt: { type: Date, required: true, default: Date.now }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  idempotencyKey: { type: String, unique: true, sparse: true, immutable: true }, idempotencyRequestHash: { type: String, immutable: true },
}, schemaOptions);
AppReleaseVersionSchema.index({ channel: 1, active: 1, publishedAt: -1 });

export const PincodeServiceability = getModel<IPincodeServiceability>("PincodeServiceability", PincodeServiceabilitySchema);
export const DeliveryArea = getModel<IDeliveryArea>("DeliveryArea", DeliveryAreaSchema);
export const Employee = getModel<IEmployee>("Employee", EmployeeSchema);
export const LedgerEntry = getModel<ILedgerEntry>("LedgerEntry", LedgerEntrySchema);
export const CashBookEntry = getModel<ICashBookEntry>("CashBookEntry", CashBookEntrySchema);
export const LoadIntimation = getModel<ILoadIntimation>("LoadIntimation", LoadIntimationSchema);
export const HouseholdGoodsBooking = getModel<IHouseholdGoodsBooking>("HouseholdGoodsBooking", HouseholdGoodsBookingSchema);
export const ThirdPartyConsent = getModel<IThirdPartyConsent>("ThirdPartyConsent", ThirdPartyConsentSchema);
export const EWayBillRecord = getModel<IEWayBillRecord>("EWayBillRecord", EWayBillRecordSchema);
export const DocumentAttachment = getModel<IDocumentAttachment>("DocumentAttachment", DocumentAttachmentSchema);
export const ScanSession = getModel<IScanSession>("ScanSession", ScanSessionSchema);
export const ScanItem = getModel<IScanItem>("ScanItem", ScanItemSchema);
export const AppReleaseVersion = getModel<IAppReleaseVersion>("AppReleaseVersion", AppReleaseVersionSchema);
