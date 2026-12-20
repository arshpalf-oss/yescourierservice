import { Schema, Types } from "mongoose";
import { DELIVERY_RUN_STATUSES } from "@/types/domain";
import { appendOnly, getModel, schemaOptions } from "@/models/helpers";

export interface IDeliveryRun {
  runNumber: string; idempotencyKey?: string; idempotencyRequestHash?: string; branch: Types.ObjectId; date: Date; rider: Types.ObjectId; vehicle?: Types.ObjectId;
  status: string; handoverStatus: "pending" | "partial" | "complete"; completionStatus: "pending" | "complete" | "reconciled";
  createdBy: Types.ObjectId; cancelledReason?: string; version: number; createdAt: Date; updatedAt: Date;
}
const DeliveryRunSchema = new Schema<IDeliveryRun>({
  runNumber: { type: String, required: true, unique: true, immutable: true }, idempotencyKey: { type: String, unique: true, sparse: true, immutable: true }, idempotencyRequestHash: { type: String, immutable: true }, branch: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  date: { type: Date, required: true, index: true }, rider: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true }, vehicle: { type: Schema.Types.ObjectId, ref: "Vehicle" },
  status: { type: String, enum: DELIVERY_RUN_STATUSES, default: "draft", index: true }, handoverStatus: { type: String, enum: ["pending", "partial", "complete"], default: "pending" },
  completionStatus: { type: String, enum: ["pending", "complete", "reconciled"], default: "pending" }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, cancelledReason: String, version: { type: Number, default: 0 },
}, schemaOptions);
DeliveryRunSchema.index({ rider: 1, date: -1, status: 1 });
DeliveryRunSchema.index({ branch: 1, date: -1, status: 1 });

export interface IDeliveryRunItem {
  run: Types.ObjectId; shipment: Types.ObjectId; awbNumber: string;
  status: "assigned" | "handed_over" | "out_for_delivery" | "delivered" | "failed" | "returned" | "cancelled";
  handoverAt?: Date; outForDeliveryAt?: Date; completedAt?: Date; returnedAt?: Date;
  proof?: Types.ObjectId; failure?: Types.ObjectId; notes?: string; createdAt: Date; updatedAt: Date;
}
const DeliveryRunItemSchema = new Schema<IDeliveryRunItem>({
  run: { type: Schema.Types.ObjectId, ref: "DeliveryRun", required: true, index: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, index: true }, awbNumber: { type: String, required: true, index: true },
  status: { type: String, enum: ["assigned", "handed_over", "out_for_delivery", "delivered", "failed", "returned", "cancelled"], default: "assigned", index: true },
  handoverAt: Date, outForDeliveryAt: Date, completedAt: Date, returnedAt: Date, proof: { type: Schema.Types.ObjectId, ref: "DeliveryProof" }, failure: { type: Schema.Types.ObjectId, ref: "FailedDeliveryAttempt" }, notes: String,
}, schemaOptions);
DeliveryRunItemSchema.index({ run: 1, shipment: 1 }, { unique: true });
DeliveryRunItemSchema.index({ shipment: 1, status: 1, createdAt: -1 });

export interface IDeliveryProof {
  shipment: Types.ObjectId; run: Types.ObjectId; rider: Types.ObjectId; recipientName: string; deliveredAt: Date;
  note?: string; signatureStorageKey?: string; photoStorageKey?: string; otpVerified: boolean; storageProvider: string; createdAt: Date;
}
const DeliveryProofSchema = new Schema<IDeliveryProof>({
  shipment: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, index: true }, run: { type: Schema.Types.ObjectId, ref: "DeliveryRun", required: true }, rider: { type: Schema.Types.ObjectId, ref: "User", required: true },
  recipientName: { type: String, required: true, trim: true, maxlength: 120 }, deliveredAt: { type: Date, required: true, default: Date.now }, note: { type: String, maxlength: 1000 },
  signatureStorageKey: String, photoStorageKey: String, otpVerified: { type: Boolean, default: false }, storageProvider: { type: String, default: "disabled" }, createdAt: { type: Date, default: Date.now, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
appendOnly(DeliveryProofSchema);

export interface IFailedDeliveryAttempt {
  shipment: Types.ObjectId; run?: Types.ObjectId; rider?: Types.ObjectId; attemptNumber: number; reason: string; note?: string;
  outcome: "reattempt" | "reschedule" | "hold" | "support" | "return" | "investigation";
  attemptedAt: Date; location: Types.ObjectId; createdBy: Types.ObjectId; createdAt: Date;
}
const FailedDeliveryAttemptSchema = new Schema<IFailedDeliveryAttempt>({
  shipment: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, index: true }, run: { type: Schema.Types.ObjectId, ref: "DeliveryRun" }, rider: { type: Schema.Types.ObjectId, ref: "User" },
  attemptNumber: { type: Number, required: true, min: 1 }, reason: { type: String, required: true }, note: String,
  outcome: { type: String, enum: ["reattempt", "reschedule", "hold", "support", "return", "investigation"], required: true }, attemptedAt: { type: Date, default: Date.now }, location: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
FailedDeliveryAttemptSchema.index({ shipment: 1, attemptNumber: 1 }, { unique: true });
FailedDeliveryAttemptSchema.index({ location: 1, attemptedAt: -1 });
FailedDeliveryAttemptSchema.index({ reason: 1, outcome: 1, attemptedAt: -1 });
appendOnly(FailedDeliveryAttemptSchema);

export interface IReturnToOriginRecord {
  returnNumber: string; shipment: Types.ObjectId; fromBranch: Types.ObjectId; toBranch: Types.ObjectId; reason: string;
  requestedBy: Types.ObjectId; approvedBy?: Types.ObjectId; customerApprovalRequired: boolean; customerApprovedAt?: Date;
  status: "initiated" | "bagged" | "manifested" | "in_transit" | "received_origin" | "returned_to_sender" | "cancelled";
  manifest?: Types.ObjectId; history: Record<string, unknown>[]; createdAt: Date; updatedAt: Date;
}
const ReturnSchema = new Schema<IReturnToOriginRecord>({
  returnNumber: { type: String, required: true, unique: true, immutable: true }, shipment: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, unique: true, index: true }, fromBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true }, toBranch: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
  reason: { type: String, required: true, maxlength: 1000 }, requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, approvedBy: { type: Schema.Types.ObjectId, ref: "User" }, customerApprovalRequired: { type: Boolean, default: false }, customerApprovedAt: Date,
  status: { type: String, enum: ["initiated", "bagged", "manifested", "in_transit", "received_origin", "returned_to_sender", "cancelled"], default: "initiated", index: true }, manifest: { type: Schema.Types.ObjectId, ref: "Manifest" }, history: [Schema.Types.Mixed],
}, schemaOptions);
ReturnSchema.index({ status: 1, fromBranch: 1, createdAt: -1 });
ReturnSchema.index({ fromBranch: 1, createdAt: -1 });
ReturnSchema.index({ toBranch: 1, createdAt: -1 });

export const DeliveryRun = getModel<IDeliveryRun>("DeliveryRun", DeliveryRunSchema);
export const DeliveryRunItem = getModel<IDeliveryRunItem>("DeliveryRunItem", DeliveryRunItemSchema);
export const DeliveryProof = getModel<IDeliveryProof>("DeliveryProof", DeliveryProofSchema);
export const FailedDeliveryAttempt = getModel<IFailedDeliveryAttempt>("FailedDeliveryAttempt", FailedDeliveryAttemptSchema);
export const ReturnToOriginRecord = getModel<IReturnToOriginRecord>("ReturnToOriginRecord", ReturnSchema);
