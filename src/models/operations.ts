import { Schema, Types } from "mongoose";
import { BAG_TYPES, MANIFEST_STATUSES, SHIPMENT_STATUSES } from "@/types/domain";
import { addressSnapshotDefinition, appendOnly, getModel, schemaOptions } from "@/models/helpers";

export interface IShipment {
  awbNumber: string; senderSnapshot: Record<string, string>; receiverSnapshot: Record<string, string>;
  originBranch: Types.ObjectId; destinationBranch: Types.ObjectId; currentBranch: Types.ObjectId;
  currentStatus: string; serviceType: string; parcelDetails: Record<string, unknown>;
  actualWeight: number; volumetricWeight: number; chargeableWeight: number;
  pricingSnapshot: Record<string, unknown>; paymentSnapshot: Record<string, unknown>; customerAccountSnapshot?: Record<string, unknown>;
  currentCustody: { type: string; id?: Types.ObjectId; name: string; since: Date };
  activeBagOrContainer?: Types.ObjectId | null; activeManifest?: Types.ObjectId | null; activeDeliveryRun?: Types.ObjectId | null;
  deliveryAttemptCount: number; deliveredAt?: Date; returnedAt?: Date; expectedDeliveryDate?: Date; estimatedDeliveryMessage?: string;
  exceptionState: "none" | "open" | "investigation" | "resolved"; returnToOrigin?: Types.ObjectId | null;
  invoice?: Types.ObjectId | null; bookedBy: Types.ObjectId; bookingDate: Date; bookingIdempotencyKey?: string; bookingRequestHash?: string; cancelledAt?: Date; version: number; createdAt: Date; updatedAt: Date;
}
const ShipmentSchema = new Schema<IShipment>({
  awbNumber: { type: String, required: true, unique: true, immutable: true, index: true },
  senderSnapshot: { type: new Schema(addressSnapshotDefinition, { _id: false }), required: true, immutable: true },
  receiverSnapshot: { type: new Schema(addressSnapshotDefinition, { _id: false }), required: true, immutable: true },
  originBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, immutable: true, index: true },
  destinationBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, immutable: true, index: true },
  currentBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  currentStatus: { type: String, enum: SHIPMENT_STATUSES, required: true, index: true },
  serviceType: { type: String, required: true, default: "standard" },
  parcelDetails: { type: Schema.Types.Mixed, required: true },
  actualWeight: { type: Number, required: true, min: 0.01 }, volumetricWeight: { type: Number, required: true, min: 0 }, chargeableWeight: { type: Number, required: true, min: 0.5 },
  pricingSnapshot: { type: Schema.Types.Mixed, required: true, immutable: true }, paymentSnapshot: { type: Schema.Types.Mixed, required: true }, customerAccountSnapshot: { type: Schema.Types.Mixed, immutable: true },
  currentCustody: { type: { type: String, enum: ["branch", "hub", "rider", "in_transit", "customer"], required: true }, id: Schema.Types.ObjectId, name: { type: String, required: true }, since: { type: Date, required: true, default: Date.now } },
  activeBagOrContainer: { type: Schema.Types.ObjectId, ref: "BagOrContainer", default: null, index: true }, activeManifest: { type: Schema.Types.ObjectId, ref: "Manifest", default: null, index: true }, activeDeliveryRun: { type: Schema.Types.ObjectId, ref: "DeliveryRun", default: null, index: true },
  deliveryAttemptCount: { type: Number, default: 0, min: 0 }, deliveredAt: Date, returnedAt: Date, expectedDeliveryDate: { type: Date, index: true }, estimatedDeliveryMessage: String,
  exceptionState: { type: String, enum: ["none", "open", "investigation", "resolved"], default: "none", index: true }, returnToOrigin: { type: Schema.Types.ObjectId, ref: "ReturnToOriginRecord", default: null },
  invoice: { type: Schema.Types.ObjectId, ref: "Invoice", default: null }, bookedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, bookingDate: { type: Date, required: true, default: Date.now, index: true }, bookingIdempotencyKey: { type: String, unique: true, sparse: true, immutable: true }, bookingRequestHash: { type: String, immutable: true }, cancelledAt: Date, version: { type: Number, default: 0 },
}, schemaOptions);
// An invoice intentionally covers many shipments. Service compare-and-set filters
// prevent concurrent invoice links on one shipment; this index is only for lookup.
ShipmentSchema.index({ invoice: 1 });
ShipmentSchema.index({ currentStatus: 1, updatedAt: -1 });
ShipmentSchema.index({ currentBranch: 1, currentStatus: 1, updatedAt: -1 });
ShipmentSchema.index({ currentBranch: 1, bookingDate: -1 });
ShipmentSchema.index({ destinationBranch: 1, bookingDate: -1 });
ShipmentSchema.index({ originBranch: 1, destinationBranch: 1, bookingDate: -1 });
ShipmentSchema.index({ "customerAccountSnapshot.customerId": 1, bookingDate: -1 });
ShipmentSchema.index({ "senderSnapshot.mobile": 1, bookingDate: -1 });
ShipmentSchema.index({ "receiverSnapshot.mobile": 1, bookingDate: -1 });
ShipmentSchema.index({ exceptionState: 1, currentStatus: 1 });

export interface IShipmentEvent {
  shipment: Types.ObjectId; awbNumber: string; eventType: string; fromStatus?: string; toStatus: string;
  location?: Types.ObjectId; locationCity?: string; actor: { id: Types.ObjectId; name: string; role: string };
  custody?: Record<string, unknown>; description: string; customerMessage?: string; publicSafe: boolean;
  metadata?: Record<string, unknown>; reason?: string; correlationId: string; idempotencyKey?: string; createdAt: Date;
}
const ShipmentEventSchema = new Schema<IShipmentEvent>({
  shipment: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, immutable: true, index: true }, awbNumber: { type: String, required: true, immutable: true, index: true },
  eventType: { type: String, required: true, immutable: true }, fromStatus: { type: String, immutable: true }, toStatus: { type: String, enum: SHIPMENT_STATUSES, required: true, immutable: true },
  location: { type: Schema.Types.ObjectId, ref: "Branch", immutable: true }, locationCity: { type: String, immutable: true }, actor: { id: { type: Schema.Types.ObjectId, ref: "User" }, name: String, role: String },
  custody: Schema.Types.Mixed, description: { type: String, required: true, immutable: true }, customerMessage: { type: String, immutable: true, maxlength: 240 }, publicSafe: { type: Boolean, default: true, immutable: true },
  metadata: { type: Schema.Types.Mixed, immutable: true }, reason: { type: String, immutable: true }, correlationId: { type: String, required: true, immutable: true, index: true }, idempotencyKey: { type: String, immutable: true, unique: true, sparse: true }, createdAt: { type: Date, default: Date.now, immutable: true, index: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, strict: "throw" });
ShipmentEventSchema.index({ shipment: 1, createdAt: 1 });
ShipmentEventSchema.index({ awbNumber: 1, createdAt: 1, publicSafe: 1 });
appendOnly(ShipmentEventSchema);

export interface IBagOrContainer {
  code: string; barcodeData: string; idempotencyKey?: string; idempotencyRequestHash?: string; type: string; customType?: string; status: "open" | "sealed" | "dispatched" | "received" | "closed";
  origin: Types.ObjectId; destination: Types.ObjectId; shipmentIds: Types.ObjectId[]; activeManifest?: Types.ObjectId | null;
  shipmentCount: number; createdBy: Types.ObjectId; sealedAt?: Date; dispatchedAt?: Date; receivedAt?: Date; closedAt?: Date; version: number; createdAt: Date; updatedAt: Date;
}
const BagSchema = new Schema<IBagOrContainer>({
  code: { type: String, required: true, unique: true, uppercase: true, immutable: true }, barcodeData: { type: String, required: true, unique: true, immutable: true }, idempotencyKey: { type: String, unique: true, sparse: true, immutable: true }, idempotencyRequestHash: { type: String, immutable: true },
  type: { type: String, enum: BAG_TYPES, required: true }, customType: String, status: { type: String, enum: ["open", "sealed", "dispatched", "received", "closed"], default: "open", index: true },
  origin: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, destination: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, shipmentIds: [{ type: Schema.Types.ObjectId, ref: "Shipment" }],
  activeManifest: { type: Schema.Types.ObjectId, ref: "Manifest", default: null, index: true }, shipmentCount: { type: Number, default: 0, min: 0 }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  sealedAt: Date, dispatchedAt: Date, receivedAt: Date, closedAt: Date, version: { type: Number, default: 0 },
}, schemaOptions);
BagSchema.index({ origin: 1, destination: 1, status: 1 });

export interface IManifest {
  manifestNumber: string; idempotencyKey?: string; idempotencyRequestHash?: string; origin: Types.ObjectId; destination: Types.ObjectId; route: Types.ObjectId;
  vehicle?: Types.ObjectId; driverSnapshot?: Record<string, string>; createdBy: Types.ObjectId; status: string; bagIds: Types.ObjectId[];
  expectedParcelCount: number; actualScannedParcelCount: number; dispatchTime?: Date; receiptTime?: Date;
  preDispatchReconciled: boolean; dispatchOverrideReason?: string; discrepancies: Record<string, unknown>[];
  statusHistory: Record<string, unknown>[]; version: number; createdAt: Date; updatedAt: Date;
}
const ManifestSchema = new Schema<IManifest>({
  manifestNumber: { type: String, required: true, unique: true, immutable: true }, idempotencyKey: { type: String, unique: true, sparse: true, immutable: true }, idempotencyRequestHash: { type: String, immutable: true }, origin: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true }, destination: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  route: { type: Schema.Types.ObjectId, ref: "Route", required: true }, vehicle: { type: Schema.Types.ObjectId, ref: "Vehicle" }, driverSnapshot: Schema.Types.Mixed, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  status: { type: String, enum: MANIFEST_STATUSES, default: "draft", index: true }, bagIds: [{ type: Schema.Types.ObjectId, ref: "BagOrContainer" }], expectedParcelCount: { type: Number, default: 0, min: 0 }, actualScannedParcelCount: { type: Number, default: 0, min: 0 },
  dispatchTime: Date, receiptTime: Date, preDispatchReconciled: { type: Boolean, default: false }, dispatchOverrideReason: String, discrepancies: [Schema.Types.Mixed], statusHistory: [Schema.Types.Mixed], version: { type: Number, default: 0 },
}, schemaOptions);
ManifestSchema.index({ status: 1, destination: 1, createdAt: -1 });
ManifestSchema.index({ origin: 1, status: 1, createdAt: -1 });
ManifestSchema.index({ origin: 1, createdAt: -1 });
ManifestSchema.index({ destination: 1, createdAt: -1 });

export interface IManifestItem {
  manifest: Types.ObjectId; shipment?: Types.ObjectId; bag?: Types.ObjectId; awbNumber?: string; expected: boolean; received: boolean;
  status: "assigned" | "dispatched" | "received" | "missing" | "extra" | "damaged" | "cancelled"; scannedAt?: Date; exceptionType?: string; createdAt: Date; updatedAt: Date;
}
const ManifestItemSchema = new Schema<IManifestItem>({
  manifest: { type: Schema.Types.ObjectId, ref: "Manifest", required: true, index: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment" }, bag: { type: Schema.Types.ObjectId, ref: "BagOrContainer" }, awbNumber: String,
  expected: { type: Boolean, default: true }, received: { type: Boolean, default: false }, status: { type: String, enum: ["assigned", "dispatched", "received", "missing", "extra", "damaged", "cancelled"], default: "assigned", index: true },
  scannedAt: Date, exceptionType: String,
}, schemaOptions);
ManifestItemSchema.index({ manifest: 1, shipment: 1 }, { unique: true, partialFilterExpression: { shipment: { $type: "objectId" } } });
ManifestItemSchema.index({ manifest: 1, bag: 1 }, { unique: true, partialFilterExpression: { bag: { $type: "objectId" } } });
ManifestItemSchema.index({ shipment: 1, status: 1 });

export interface IScanRecord {
  idempotencyKey: string; requestHash: string; entityType: "shipment" | "bag" | "manifest" | "delivery_run" | "load_intimation" | "household_goods" | "third_party_consent" | "eway_bill"; entityId: Types.ObjectId; action: string;
  actor: Types.ObjectId; branch: Types.ObjectId; requestId: string; deviceId: string; userAgent?: string; result: "success" | "duplicate" | "error"; response?: Record<string, unknown>; createdAt: Date;
}
const ScanRecordSchema = new Schema<IScanRecord>({
  idempotencyKey: { type: String, required: true, unique: true, immutable: true }, requestHash: { type: String, required: true, immutable: true }, entityType: { type: String, enum: ["shipment", "bag", "manifest", "delivery_run", "load_intimation", "household_goods", "third_party_consent", "eway_bill"], required: true }, entityId: { type: Schema.Types.ObjectId, required: true, index: true },
  action: { type: String, required: true }, actor: { type: Schema.Types.ObjectId, ref: "User", required: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, requestId: { type: String, required: true },
  deviceId: { type: String, required: true, default: "unknown" }, userAgent: { type: String, maxlength: 500 },
  result: { type: String, enum: ["success", "duplicate", "error"], required: true }, response: Schema.Types.Mixed, createdAt: { type: Date, default: Date.now, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
ScanRecordSchema.index({ entityId: 1, action: 1, createdAt: -1 });
appendOnly(ScanRecordSchema);

export const Shipment = getModel<IShipment>("Shipment", ShipmentSchema);
export const ShipmentEvent = getModel<IShipmentEvent>("ShipmentEvent", ShipmentEventSchema);
export const BagOrContainer = getModel<IBagOrContainer>("BagOrContainer", BagSchema);
export const Manifest = getModel<IManifest>("Manifest", ManifestSchema);
export const ManifestItem = getModel<IManifestItem>("ManifestItem", ManifestItemSchema);
export const ScanRecord = getModel<IScanRecord>("ScanRecord", ScanRecordSchema);
