import { Schema, Types } from "mongoose";
import { appendOnly, getModel, schemaOptions } from "@/models/helpers";

export interface IExceptionCase {
  caseNumber: string; type: string; severity: "low" | "medium" | "high" | "critical"; status: "open" | "in_progress" | "resolved" | "closed";
  owner?: Types.ObjectId; branch?: Types.ObjectId; region?: Types.ObjectId; shipment?: Types.ObjectId; manifest?: Types.ObjectId; bag?: Types.ObjectId; awbNumber?: string;
  notes: string; attachments: { provider: string; key: string; uploadedBy?: Types.ObjectId; createdAt: Date }[];
  resolutionAction?: string; resolutionNotes?: string; resolvedBy?: Types.ObjectId; resolvedAt?: Date; correlationId: string; createdAt: Date; updatedAt: Date;
}
const ExceptionSchema = new Schema<IExceptionCase>({
  caseNumber: { type: String, required: true, unique: true, immutable: true }, type: { type: String, required: true, index: true }, severity: { type: String, enum: ["low", "medium", "high", "critical"], default: "medium", index: true },
  status: { type: String, enum: ["open", "in_progress", "resolved", "closed"], default: "open", index: true }, owner: { type: Schema.Types.ObjectId, ref: "User" }, branch: { type: Schema.Types.ObjectId, ref: "Branch", index: true }, region: { type: Schema.Types.ObjectId, ref: "Region" },
  shipment: { type: Schema.Types.ObjectId, ref: "Shipment", index: true }, manifest: { type: Schema.Types.ObjectId, ref: "Manifest" }, bag: { type: Schema.Types.ObjectId, ref: "BagOrContainer" }, awbNumber: { type: String, index: true },
  notes: { type: String, required: true, maxlength: 3000 }, attachments: [{ provider: { type: String, default: "disabled" }, key: String, uploadedBy: { type: Schema.Types.ObjectId, ref: "User" }, createdAt: { type: Date, default: Date.now } }],
  resolutionAction: String, resolutionNotes: String, resolvedBy: { type: Schema.Types.ObjectId, ref: "User" }, resolvedAt: Date, correlationId: { type: String, required: true, index: true },
}, schemaOptions);
ExceptionSchema.index({ status: 1, severity: -1, createdAt: -1 });
ExceptionSchema.index({ branch: 1, status: 1, createdAt: -1 });

export interface INotificationEvent {
  recipientUser?: Types.ObjectId; recipientRole?: string; branch?: Types.ObjectId; region?: Types.ObjectId;
  type: string; severity: "low" | "medium" | "high" | "critical"; title: string; body: string;
  entityType?: string; entityId?: Types.ObjectId; entityUrl?: string; dedupeKey?: string;
  readAt?: Date; readReceipts: { user: Types.ObjectId; readAt: Date }[]; createdAt: Date;
}
const NotificationSchema = new Schema<INotificationEvent>({
  recipientUser: { type: Schema.Types.ObjectId, ref: "User", index: true },
  recipientRole: { type: String, enum: ["super_admin", "national_operations", "regional_manager", "branch_manager", "hub_manager", "booking_staff", "hub_staff", "dispatcher", "delivery_rider", "customer_support", "finance", "auditor"], index: true },
  branch: { type: Schema.Types.ObjectId, ref: "Branch", index: true }, region: { type: Schema.Types.ObjectId, ref: "Region", index: true },
  type: { type: String, required: true, index: true }, severity: { type: String, enum: ["low", "medium", "high", "critical"], default: "medium", index: true },
  title: { type: String, required: true, trim: true, maxlength: 180 }, body: { type: String, required: true, trim: true, maxlength: 1000 },
  entityType: { type: String, maxlength: 80 }, entityId: Schema.Types.ObjectId,
  entityUrl: { type: String, maxlength: 500 }, dedupeKey: { type: String, unique: true, sparse: true, maxlength: 160 },
  readAt: Date, readReceipts: [{ user: { type: Schema.Types.ObjectId, ref: "User", required: true }, readAt: { type: Date, required: true, default: Date.now } }],
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, strict: "throw" });
NotificationSchema.index({ recipientUser: 1, createdAt: -1 });
NotificationSchema.index({ branch: 1, createdAt: -1 });
NotificationSchema.index({ region: 1, createdAt: -1 });
NotificationSchema.index({ recipientRole: 1, createdAt: -1 });
NotificationSchema.index({ type: 1, severity: 1, createdAt: -1 });
NotificationSchema.index({ "readReceipts.user": 1, createdAt: -1 });
// Read receipts are the only mutable portion; notification content remains append-only.
function assertNotificationReadUpdate(update: Record<string, unknown>) {
  const allowed: Record<string, string[]> = { $addToSet: ["readReceipts"], $pull: ["readReceipts"], $set: ["readAt"], $unset: ["readAt"] };
  for (const [operator, value] of Object.entries(update)) {
    const fields = allowed[operator];
    if (!fields || !value || typeof value !== "object" || Object.keys(value).some((field) => !fields.includes(field))) {
      throw new Error("Only notification read state can be modified");
    }
  }
}
NotificationSchema.pre("updateOne", function (next) {
  try { assertNotificationReadUpdate((this.getUpdate() ?? {}) as Record<string, unknown>); next(); } catch (error) { next(error as Error); }
});
NotificationSchema.pre("findOneAndUpdate", function (next) {
  try { assertNotificationReadUpdate((this.getUpdate() ?? {}) as Record<string, unknown>); next(); } catch (error) { next(error as Error); }
});
NotificationSchema.pre("deleteOne", function (next) { next(new Error("Notifications cannot be deleted")); });
NotificationSchema.pre("findOneAndDelete", function (next) { next(new Error("Notifications cannot be deleted")); });

export interface IAdminAuditLog {
  actor: { id?: Types.ObjectId; name: string; role: string }; branch?: Types.ObjectId; region?: Types.ObjectId;
  action: string; entityType: string; entityId?: string; oldValue?: unknown; newValue?: unknown; reason?: string;
  correlationId: string; ip?: string; userAgent?: string; createdAt: Date;
}
const AuditSchema = new Schema<IAdminAuditLog>({
  actor: { id: { type: Schema.Types.ObjectId, ref: "User" }, name: { type: String, required: true }, role: { type: String, required: true } }, branch: { type: Schema.Types.ObjectId, ref: "Branch", index: true }, region: { type: Schema.Types.ObjectId, ref: "Region" },
  action: { type: String, required: true, index: true }, entityType: { type: String, required: true, index: true }, entityId: { type: String, index: true }, oldValue: Schema.Types.Mixed, newValue: Schema.Types.Mixed, reason: { type: String, maxlength: 1000 },
  correlationId: { type: String, required: true, index: true }, ip: String, userAgent: String, createdAt: { type: Date, default: Date.now, immutable: true, index: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
AuditSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
AuditSchema.index({ "actor.id": 1, createdAt: -1 });
AuditSchema.index({ createdAt: -1 });
AuditSchema.index({ branch: 1, createdAt: -1 });
AuditSchema.index({ region: 1, createdAt: -1 });
appendOnly(AuditSchema);

export interface IPickupRequest {
  reference: string; type: "pickup" | "business_enquiry"; name: string; mobile: string; email?: string; company?: string;
  pickupAddress?: string; city: string; state: string; pinCode: string; preferredDate?: Date; parcelDescription?: string;
  status: "new" | "contacted" | "scheduled" | "completed" | "cancelled"; assignedBranch?: Types.ObjectId; notes?: string; createdAt: Date; updatedAt: Date;
}
const PickupRequestSchema = new Schema<IPickupRequest>({
  reference: { type: String, required: true, unique: true, immutable: true }, type: { type: String, enum: ["pickup", "business_enquiry"], required: true, index: true }, name: { type: String, required: true, trim: true, maxlength: 120 }, mobile: { type: String, required: true, trim: true, maxlength: 20 },
  email: { type: String, trim: true, lowercase: true }, company: String, pickupAddress: String, city: { type: String, required: true }, state: { type: String, required: true }, pinCode: { type: String, required: true, match: /^\d{6}$/ }, preferredDate: Date, parcelDescription: { type: String, maxlength: 1000 },
  status: { type: String, enum: ["new", "contacted", "scheduled", "completed", "cancelled"], default: "new", index: true }, assignedBranch: { type: Schema.Types.ObjectId, ref: "Branch" }, notes: String,
}, schemaOptions);
PickupRequestSchema.index({ status: 1, createdAt: -1 });
PickupRequestSchema.index({ mobile: 1, createdAt: -1 });

export const ExceptionCase = getModel<IExceptionCase>("ExceptionCase", ExceptionSchema);
export const NotificationEvent = getModel<INotificationEvent>("NotificationEvent", NotificationSchema);
/** Public domain name; retained collection name preserves existing notification history. */
export const Notification = NotificationEvent;
export const AdminAuditLog = getModel<IAdminAuditLog>("AdminAuditLog", AuditSchema);
export const PickupRequest = getModel<IPickupRequest>("PickupRequest", PickupRequestSchema);
