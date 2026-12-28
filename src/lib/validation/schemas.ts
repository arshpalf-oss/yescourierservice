import { z } from "zod";
import { CUSTOMER_TYPES, LOCATION_CAPABILITIES, PAYMENT_TYPES, ROLES, SHIPMENT_STATUSES } from "@/types/domain";
import { isCentAmount } from "@/lib/money";

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid record identifier");
export const mobile = z.string().trim().min(8).max(20).regex(/^[+0-9][0-9\s-]{7,18}$/, "Enter a valid phone number");
export const pinCode = z.string().trim().regex(/^\d{6}$/, "Enter a 6-digit PIN code");
const centPrecision = { message: "Use at most two decimal places" };
export const money = z.coerce.number().finite().min(0).max(100_000_000).refine(isCentAmount, centPrecision);
export const positiveMoney = z.coerce.number().finite().positive().max(100_000_000).refine(isCentAmount, centPrecision);
export const signedMoney = z.coerce.number().finite().min(-100_000_000).max(100_000_000).refine(isCentAmount, centPrecision);
export const positiveWeight = z.coerce.number().finite().positive().max(10_000);
export const idempotencyKey = z.string().trim().min(8).max(100).regex(/^[a-zA-Z0-9:_-]+$/);
/** Browser datetime-local values are interpreted explicitly as Asia/Kolkata, never host-local time. */
export const dateTimeInput = z.preprocess((value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+05:30` : value, z.string().datetime({ offset: true }));
export const semanticVersion = z.string().trim().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/, "Use semantic versioning, for example 1.2.0");

export const loginSchema = z.object({
  email: z.string().trim().email().max(160).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128),
}).strict();

export const initialSetupSchema = z.object({
  setupSecret: z.string().min(32).max(256),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128).regex(/[A-Za-z]/, "Include at least one letter").regex(/\d/, "Include at least one number"),
  confirmPassword: z.string().min(12).max(128),
}).strict().refine((value) => value.password === value.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

const addressInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  mobile: mobile.optional(),
  email: z.string().trim().email().max(160).optional().or(z.literal("")),
  address: z.string().trim().min(5).max(500).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  pinCode: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict();

export const bookingSchema = z.object({
  originBranchId: objectId,
  destinationBranchId: objectId,
  sender: addressInput.default({}),
  receiver: addressInput.default({}),
  parcelCategory: z.string().trim().min(2).max(80).optional(),
  packages: z.coerce.number().int().min(1).max(10_000).optional(),
  actualWeight: positiveWeight.optional(),
  dimensions: z.object({ length: positiveWeight, width: positiveWeight, height: positiveWeight }).strict().optional(),
  declaredValue: money.optional(),
  serviceType: z.string().trim().min(2).max(50).default("standard"),
  paymentType: z.enum(PAYMENT_TYPES).default("paid_counter"),
  customerId: objectId.optional(),
  codAmount: money.optional(),
  mode: z.enum(["counter_dropoff", "pickup_requested"]).default("counter_dropoff"),
  pickupAddress: z.string().trim().max(500).optional(),
  specialInstructions: z.string().trim().max(1000).optional(),
  internalNotes: z.string().trim().max(2000).optional(),
  override: z.object({ amount: money, reason: z.string().trim().min(5).max(1000) }).strict().optional(),
  idempotencyKey: idempotencyKey.optional(),
}).strict();
export type BookingInput = z.infer<typeof bookingSchema>;

export const operationListSchema = z.object({
  id: objectId.optional(), code: z.string().trim().max(80).optional(), awb: z.string().trim().max(80).optional(), status: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const shipmentListSchema = z.object({
  awb: z.string().trim().max(50).optional(), q: z.string().trim().max(100).optional(), status: z.enum(SHIPMENT_STATUSES).optional(), branchId: objectId.optional(),
  customerId: objectId.optional(), paymentType: z.enum(PAYMENT_TYPES).optional(), serviceType: z.string().trim().max(50).optional(), city: z.string().trim().max(100).optional(), pinCode: z.string().regex(/^\d{6}$/).optional(),
  pending: z.preprocess((value) => value === undefined ? undefined : value === "true" || value === true, z.boolean()).optional(),
  ageing: z.enum(["overdue", "0-2", "3-7", "8-plus"]).optional(), format: z.enum(["json", "csv"]).default("json"),
  from: z.string().date().optional(), to: z.string().date().optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();
export const shipmentPatchSchema = z.object({
  specialInstructions: z.string().trim().max(1000).optional(), internalNotes: z.string().trim().max(2000).optional(),
  reason: z.string().trim().min(5).max(1000), idempotencyKey,
}).strict().refine((value) => value.specialInstructions !== undefined || value.internalNotes !== undefined, { message: "No editable shipment field was supplied" });
export const shipmentCancelSchema = z.object({ reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict();

export const scanShipmentSchema = z.object({
  code: z.string().trim().min(3).max(80),
  action: z.enum(["accept_origin", "inward", "sort", "pickup_assign", "picked_up", "hand_over", "receive_from_rider", "damage", "missing", "investigate", "override"]),
  branchId: objectId,
  idempotencyKey,
  reason: z.string().trim().max(1000).optional(),
  targetStatus: z.enum(SHIPMENT_STATUSES).optional(),
  deliveryRunId: objectId.optional(),
  assigneeId: objectId.optional(),
}).strict();

export const scanBagSchema = z.object({
  code: z.string().trim().min(3).max(80), branchId: objectId,
  action: z.enum(["add_shipment", "remove_shipment", "seal"]), shipmentCode: z.string().trim().min(3).max(80).optional(),
  reason: z.string().trim().max(1000).optional(), idempotencyKey,
}).strict();
export const scanManifestSchema = z.object({
  code: z.string().trim().min(3).max(80), branchId: objectId,
  action: z.enum(["seal", "dispatch", "receive", "reconcile"]),
  expectedParcelCount: z.coerce.number().int().min(0).optional(), overrideReason: z.string().trim().max(1000).optional(),
  receivedAwbs: z.array(z.string().trim().min(3).max(80)).max(100000).default([]), damagedAwbs: z.array(z.string().trim().min(3).max(80)).max(100000).default([]),
  notes: z.string().trim().max(2000).optional(), idempotencyKey,
}).strict();

export const bagCreateSchema = z.object({
  code: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9-]+$/).transform((v) => v.toUpperCase()),
  type: z.enum(["bag", "sack", "carton", "container", "loose_dispatch", "custom"]),
  customType: z.string().trim().min(2).max(50).optional(),
  originBranchId: objectId, destinationBranchId: objectId, idempotencyKey: idempotencyKey.optional(),
}).strict();
export const bagShipmentSchema = z.object({ shipmentId: objectId, idempotencyKey, reason: z.string().trim().max(1000).optional() }).strict();
export const bagSealSchema = z.object({ idempotencyKey }).strict();

export const manifestCreateSchema = z.object({
  originBranchId: objectId, destinationBranchId: objectId, routeId: objectId,
  vehicleId: objectId.optional(), driverName: z.string().trim().max(120).optional(), driverPhone: mobile.optional(),
  idempotencyKey: idempotencyKey.optional(),
}).strict();
export const manifestBagSchema = z.object({ bagId: objectId, idempotencyKey }).strict();
export const manifestShipmentSchema = z.object({ shipmentId: objectId, looseOverrideReason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();
export const manifestSealSchema = z.object({ expectedParcelCount: z.coerce.number().int().min(0).max(1_000_000), overrideReason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();
export const manifestDispatchSchema = z.object({ overrideReason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();
export const manifestReceiveSchema = z.object({ receivedAwbs: z.array(z.string().trim().min(3).max(80)).max(100_000), damagedAwbs: z.array(z.string().trim().min(3).max(80)).max(100_000).default([]), notes: z.string().trim().max(2000).optional(), idempotencyKey }).strict();
export const manifestReconcileSchema = z.object({ overrideReason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();

export const deliveryRunCreateSchema = z.object({
  branchId: objectId, date: z.string().date(), riderId: objectId, vehicleId: objectId.optional(), ruleOverrideReason: z.string().trim().min(5).max(1000).optional(), shipmentIds: z.array(objectId).max(500).default([]), idempotencyKey: idempotencyKey.optional(),
}).strict();
export const deliveryAssignmentSchema = z.object({ shipmentIds: z.array(objectId).min(1).max(500), ruleOverrideReason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();
export const deliveryHandoverSchema = z.object({ shipmentIds: z.array(objectId).min(1).max(500), idempotencyKey }).strict();
export const riderOutForDeliverySchema = z.object({ idempotencyKey }).strict();
export const riderDeliverSchema = z.object({ recipientName: z.string().trim().min(2).max(120), note: z.string().trim().max(1000).optional(), signatureStorageKey: z.string().max(500).optional(), photoStorageKey: z.string().max(500).optional(), otpVerified: z.boolean().optional(), paymentMode: z.enum(["cash", "upi_manual", "bank_manual"]).optional(), paymentReference: z.string().trim().max(150).optional(), idempotencyKey }).strict();
export const riderFailSchema = z.object({
  reason: z.string().trim().min(3).max(150), note: z.string().trim().max(1000).optional(),
  outcome: z.enum(["reattempt", "reschedule", "hold", "support", "return", "investigation"]), idempotencyKey,
}).strict().superRefine((value, context) => {
  if (value.reason.toLowerCase() === "other" && !value.note?.trim()) context.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "A note is required for Other" });
});
export const returnInitiateSchema = z.object({ reason: z.string().trim().min(5).max(1000), customerApproved: z.boolean().default(false), approvalNote: z.string().trim().max(1000).optional(), idempotencyKey }).strict();
export const returnCompleteSchema = z.object({ receivedByName: z.string().trim().min(2).max(120), note: z.string().trim().max(1000).optional(), idempotencyKey }).strict();

export const riderReturnSchema = z.object({ disposition: z.enum(["branch", "hold"]), note: z.string().trim().max(1000).optional(), reason: z.string().trim().min(5).max(1000).optional(), idempotencyKey }).strict();

export const branchSchema = z.object({
  name: z.string().trim().min(2).max(140), code: z.string().trim().min(2).max(20).regex(/^[a-zA-Z0-9-]+$/).transform((v) => v.toUpperCase()), locationType: z.enum(["branch", "hub"]),
  address: z.string().trim().min(5).max(500), city: z.string().trim().min(2).max(100), state: z.string().trim().min(2).max(100), pinCode,
  regionId: objectId, contactPhone: mobile, contactEmail: z.string().trim().email().optional().or(z.literal("")), operatingHours: z.string().trim().min(3).max(200),
  active: z.boolean().default(true), managerIds: z.array(objectId).max(50).default([]), staffIds: z.array(objectId).max(500).default([]), capabilities: z.array(z.enum(LOCATION_CAPABILITIES)).min(1),
}).strict();
export const regionSchema = z.object({ name: z.string().trim().min(2).max(100), code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()), states: z.array(z.string().trim().min(2)).min(1), managerIds: z.array(objectId).default([]), active: z.boolean().default(true) }).strict();
export const routeSchema = z.object({
  originBranchId: objectId, destinationBranchId: objectId, code: z.string().trim().min(2).max(50).transform((v) => v.toUpperCase()), active: z.boolean().default(true),
  expectedTransitHours: z.coerce.number().int().min(1).max(720), serviceDays: z.array(z.coerce.number().int().min(0).max(6)).min(1), vehicleId: objectId.optional(), capacityNote: z.string().max(500).optional(), operationalNotes: z.string().max(2000).optional(), reverseRouteId: objectId.optional(),
}).strict().refine((value) => value.originBranchId !== value.destinationBranchId, { message: "Origin and destination must differ", path: ["destinationBranchId"] });

export const customerSchema = z.object({
  homeBranchId: objectId, name: z.string().trim().min(2).max(120), mobile, email: z.string().trim().email().optional().or(z.literal("")), company: z.string().trim().max(160).optional(), gstNumber: z.string().trim().max(30).optional(),
  address: z.string().trim().min(5).max(500), city: z.string().trim().min(2).max(100), state: z.string().trim().min(2).max(100), pinCode,
  type: z.enum(CUSTOMER_TYPES), accountStatus: z.enum(["active", "suspended", "closed"]).default("active"), creditLimit: money.default(0), codLimit: money.default(0),
}).strict();
export const creditAdjustmentSchema = z.object({ customerId: objectId, type: z.enum(["credit_limit", "cod_limit", "outstanding", "cod_outstanding", "status", "customer_type"]), value: signedMoney.optional(), status: z.enum(["active", "suspended", "closed"]).optional(), customerType: z.enum(CUSTOMER_TYPES).optional(), reason: z.string().trim().min(5).max(1000) }).strict().refine((v) => v.value !== undefined || v.status !== undefined || v.customerType !== undefined, { message: "A value, status or customer type is required" });
export const customerUpdateSchema = customerSchema.omit({ type: true, accountStatus: true, creditLimit: true, codLimit: true }).partial().extend({ reason: z.string().trim().min(5).max(1000) }).strict();

export const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(160).transform((v) => v.toLowerCase()), password: z.string().min(10).max(128).regex(/[A-Z]/, "Use an uppercase letter").regex(/[a-z]/, "Use a lowercase letter").regex(/\d/, "Use a number"),
  role: z.enum(ROLES), phone: mobile.optional(), branchIds: z.array(objectId).max(100).default([]), regionIds: z.array(objectId).max(100).default([]), active: z.boolean().default(true),
}).strict();
export const userUpdateSchema = userCreateSchema.omit({ password: true }).extend({ password: z.string().min(10).max(128).optional(), reason: z.string().trim().min(5).max(1000) }).strict();

export const pickupRequestSchema = z.object({
  type: z.enum(["pickup", "business_enquiry"]).default("pickup"), name: z.string().trim().min(2).max(120), mobile, email: z.string().trim().email().max(160).optional().or(z.literal("")), company: z.string().trim().max(160).optional(),
  pickupAddress: z.string().trim().min(5).max(500).optional(), city: z.string().trim().min(2).max(100), state: z.string().trim().min(2).max(100), pinCode,
  preferredDate: z.string().date().optional(), parcelDescription: z.string().trim().max(1000).optional(), website: z.string().max(0).optional(),
}).strict();

export const exceptionResolveSchema = z.object({ status: z.enum(["in_progress", "resolved", "closed"]), resolutionAction: z.string().trim().min(3).max(150), resolutionNotes: z.string().trim().min(5).max(2000), ownerId: objectId.optional() }).strict();
export const pickupRequestUpdateSchema = z.object({
  status: z.enum(["new", "contacted", "scheduled", "cancelled"]).optional(),
  assignedBranchId: objectId.nullable().optional(), notes: z.string().trim().max(2000).optional(),
  reason: z.string().trim().min(5).max(1000),
}).strict().refine((value) => value.status !== undefined || value.assignedBranchId !== undefined || value.notes !== undefined, { message: "No pickup-request change was supplied" });
export const reportQuerySchema = z.object({
  report: z.enum(["shipment-volume", "ageing", "delivery-performance", "failed-reasons", "returns", "throughput", "rider-performance", "manifest-discrepancies", "credit-outstanding", "revenue", "price-overrides", "invoice-status", "audit"]),
  from: z.string().date().optional(), to: z.string().date().optional(), branchId: objectId.optional(), customerId: objectId.optional(), city: z.string().trim().max(100).optional(), state: z.string().trim().max(100).optional(), serviceType: z.string().trim().max(50).optional(), routeId: objectId.optional(), riderId: objectId.optional(), format: z.enum(["json", "csv", "pdf"]).default("json"),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(5).max(500).default(100),
}).strict();

export const invoiceCreateSchema = z.object({ customerId: objectId, shipmentIds: z.array(objectId).min(1).max(500), issueDate: z.string().date(), dueDate: z.string().date(), notes: z.string().trim().max(1000).optional() }).strict().refine((v) => v.dueDate >= v.issueDate, { message: "Due date cannot precede issue date", path: ["dueDate"] });
export const collectionSchema = z.object({ collectionId: objectId, shipmentId: objectId.optional(), customerId: objectId.optional(), branchId: objectId, amount: positiveMoney, paymentMode: z.enum(["cash", "upi_manual", "bank_manual"]), reference: z.string().trim().max(150).optional(), reason: z.string().trim().min(5).max(1000).optional() }).strict();
export const remittanceSchema = z.object({ branchId: objectId, collectionIds: z.array(objectId).min(1).max(1000), reference: z.string().trim().min(3).max(150), notes: z.string().trim().max(1000).optional() }).strict();

export const rateCardSchema = z.object({
  name: z.string().trim().min(2).max(120), code: z.string().trim().min(2).max(50).transform((v) => v.toUpperCase()), active: z.boolean().default(true), priority: z.coerce.number().int().default(0),
  originBranchId: objectId.optional(), destinationBranchId: objectId.optional(), originCity: z.string().trim().max(100).optional(), destinationCity: z.string().trim().max(100).optional(),
  originState: z.string().trim().max(100).optional(), destinationState: z.string().trim().max(100).optional(), zone: z.string().trim().max(100).optional(), serviceType: z.string().trim().max(50).optional(),
  weightSlabs: z.array(z.object({ upToKg: z.coerce.number().positive().max(10000), price: money }).strict()).min(1).max(100),
  volumetricDivisor: z.coerce.number().int().min(1).max(100000).default(5000), minimumCharge: money.default(0), serviceCharge: money.default(0), additionalKgPrice: money.default(0),
  codSurchargeType: z.enum(["fixed", "percent"]).default("fixed"), codSurchargeValue: money.default(0), handlingSurcharge: money.default(0),
  discountType: z.enum(["fixed", "percent"]).default("fixed"), discountValue: money.default(0), validFrom: z.string().date().optional(), validUntil: z.string().date().optional(), reason: z.string().trim().min(5).max(1000),
}).strict();
export const customerRateCardSchema = z.object({ customerId: objectId, rateCardId: objectId, priority: z.coerce.number().int().default(100), validFrom: z.string().date().optional(), validUntil: z.string().date().optional(), reason: z.string().trim().min(5).max(1000) }).strict();
export const settingUpdateSchema = z.object({ key: z.enum(["company", "website", "legal", "bookingFields", "operations", "delivery", "invoicing", "householdGoods", "ewayBill"]), value: z.unknown(), reason: z.string().trim().min(5).max(1000) }).strict();
export const roleUpdateSchema = z.object({ role: z.enum(ROLES), name: z.string().trim().min(2).max(100), description: z.string().trim().max(500).default(""), permissions: z.array(z.string().trim().min(2).max(100)).max(200), reason: z.string().trim().min(5).max(1000) }).strict();
export const archiveSchema = z.object({ reason: z.string().trim().min(5).max(1000) }).strict();

export const invoicePaymentSchema = z.object({ invoiceId: objectId, branchId: objectId, amount: positiveMoney, paymentMode: z.enum(["cash", "upi_manual", "bank_manual"]), reference: z.string().trim().min(3).max(150), reason: z.string().trim().min(5).max(1000) }).strict();
export const invoiceAdjustmentSchema = z.object({ status: z.enum(["cancelled", "credit_note"]), reason: z.string().trim().min(5).max(1000) }).strict();
export const remittanceReconcileSchema = z.object({ reason: z.string().trim().min(5).max(1000) }).strict();

export const pincodeServiceabilitySchema = z.object({
  branchId: objectId, pinCode, areaCode: z.string().trim().min(2).max(50).transform((v) => v.toUpperCase()), areaName: z.string().trim().min(2).max(160),
  serviceTypes: z.array(z.string().trim().min(2).max(50)).min(1).max(30), codAvailable: z.boolean().default(false), pickupAvailable: z.boolean().default(false),
  deliveryDays: z.coerce.number().int().min(0).max(365).default(1), remarks: z.string().trim().max(1000).optional(), reason: z.string().trim().min(5).max(1000),
}).strict();
export const deliveryAreaSchema = z.object({
  areaCode: z.string().trim().min(2).max(50).transform((v) => v.toUpperCase()), name: z.string().trim().min(2).max(160), branchId: objectId, pinCode, city: z.string().trim().min(2).max(100), state: z.string().trim().min(2).max(100),
  zone: z.string().trim().min(2).max(100).optional(), serviceTypes: z.array(z.string().trim().min(2).max(50)).min(1).max(30).default(["standard"]),
  deliveryDays: z.coerce.number().int().min(0).max(365).default(1), codAvailable: z.boolean().default(false), pickupAvailable: z.boolean().default(false), remarks: z.string().trim().max(1000).optional(), reason: z.string().trim().min(5).max(1000),
}).strict();
export const employeeSchema = z.object({
  employeeCode: z.string().trim().min(2).max(50).transform((v) => v.toUpperCase()), userId: objectId.optional(), name: z.string().trim().min(2).max(120), mobile,
  email: z.string().trim().email().max(160).optional().or(z.literal("")), designation: z.string().trim().min(2).max(100), department: z.string().trim().min(2).max(100).optional(), employmentType: z.enum(["permanent", "contract", "temporary", "partner"]).default("permanent"),
  address: z.string().trim().max(500).optional(), emergencyContactName: z.string().trim().max(120).optional(), emergencyContactMobile: mobile.optional(),
  branchId: objectId, regionId: objectId.optional(), joiningDate: z.string().date().optional(), exitDate: z.string().date().optional(), notes: z.string().trim().max(2000).optional(), reason: z.string().trim().min(5).max(1000),
}).strict();
export const ledgerEntrySchema = z.object({
  branchId: objectId, customerId: objectId.optional(), shipmentId: objectId.optional(), invoiceId: objectId.optional(), collectionId: objectId.optional(),
  entryType: z.enum(["invoice", "payment", "credit_note", "manual_debit", "manual_credit", "cod", "cash", "adjustment"]), direction: z.enum(["debit", "credit"]),
  amount: positiveMoney, balanceField: z.enum(["outstandingBalance", "codOutstanding"]).default("outstandingBalance"), entryDate: z.string().date(), reference: z.string().trim().max(150).optional(), reason: z.string().trim().min(5).max(1000), idempotencyKey: idempotencyKey.optional(),
}).strict().superRefine((value, context) => {
  if (["manual_debit", "manual_credit", "adjustment"].includes(value.entryType) && !value.customerId) context.addIssue({ code: z.ZodIssueCode.custom, path: ["customerId"], message: "A customer is required for a manual ledger adjustment" });
});
export const cashBookEntrySchema = z.object({
  branchId: objectId, entryType: z.enum(["receipt", "payment"]), amount: positiveMoney, paymentMode: z.enum(["cash", "upi_manual", "bank_manual"]),
  reference: z.string().trim().max(150).optional(), reason: z.string().trim().min(5).max(1000), collectionId: objectId.optional(), entryDate: z.string().date(), idempotencyKey: idempotencyKey.optional(),
}).strict().superRefine((value, context) => {
  if (value.paymentMode !== "cash" && (!value.reference || value.reference.trim().length < 3)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["reference"], message: "A reference is required for UPI or bank entries" });
});
export const loadIntimationSchema = z.object({
  manifestId: objectId.optional(), originBranchId: objectId, destinationBranchId: objectId, vehicleRegistration: z.string().trim().max(40).optional(), vehicleType: z.string().trim().max(50).optional(),
  transporterName: z.string().trim().max(160).optional(), lrNumber: z.string().trim().max(80).optional(), lrDate: z.string().date().optional(), sealNumber: z.string().trim().max(80).optional(), driverName: z.string().trim().max(120).optional(), driverPhone: mobile.optional(),
  expectedDeparture: dateTimeInput.optional(), expectedArrival: dateTimeInput.optional(), notes: z.string().trim().max(2000).optional(), reason: z.string().trim().max(1000).optional(), idempotencyKey: idempotencyKey.optional(),
}).strict().refine((value) => value.originBranchId !== value.destinationBranchId, { message: "Origin and destination must differ", path: ["destinationBranchId"] }).refine((value) => !value.expectedDeparture || !value.expectedArrival || value.expectedArrival >= value.expectedDeparture, { message: "Expected arrival cannot precede departure", path: ["expectedArrival"] });
export const loadIntimationStatusSchema = z.object({ status: z.enum(["submitted", "acknowledged", "shared", "departed", "arrived", "closed", "cancelled"]), actualDeparture: dateTimeInput.optional(), actualArrival: dateTimeInput.optional(), reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict()
  .refine((value) => !value.actualDeparture || !value.actualArrival || value.actualArrival >= value.actualDeparture, { message: "Actual arrival cannot precede departure", path: ["actualArrival"] });
export const householdGoodsSchema = z.object({
  shipmentId: objectId.optional(), customerName: z.string().trim().min(2).max(120), customerMobile: mobile, customerEmail: z.string().trim().email().max(160).optional().or(z.literal("")), originBranchId: objectId, destinationBranchId: objectId,
  pickupAddress: z.string().trim().min(5).max(500).optional(), deliveryAddress: z.string().trim().min(5).max(500).optional(), pickupDate: z.string().date().optional(), deliveryDate: z.string().date().optional(), inventory: z.array(z.object({ description: z.string().trim().min(2).max(300), quantity: z.coerce.number().int().min(1).max(10000), declaredValue: money }).strict()).min(1).max(200),
  packingRequired: z.boolean().default(false), storageRequired: z.boolean().default(false), insuranceRequired: z.boolean().default(false), specialInstructions: z.string().trim().max(2000).optional(), quotedAmount: money.default(0), reason: z.string().trim().max(1000).optional(), idempotencyKey: idempotencyKey.optional(),
}).strict().refine((value) => value.originBranchId !== value.destinationBranchId, { message: "Origin and destination must differ", path: ["destinationBranchId"] }).refine((value) => !value.pickupDate || !value.deliveryDate || value.deliveryDate >= value.pickupDate, { message: "Delivery date cannot precede pickup date", path: ["deliveryDate"] });
export const householdGoodsStatusSchema = z.object({ status: z.enum(["confirmed", "in_transit", "delivered", "cancelled"]), reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict();
export const thirdPartyConsentSchema = z.object({
  shipmentId: objectId.optional(), branchId: objectId, customerName: z.string().trim().min(2).max(120), customerMobile: mobile, providerName: z.string().trim().min(2).max(160),
  purpose: z.string().trim().min(5).max(500), scope: z.string().trim().min(5).max(1000), status: z.enum(["draft", "active"]).default("active"),
  grantedByName: z.string().trim().min(2).max(120).optional(), grantedAt: dateTimeInput.optional(), expiresAt: dateTimeInput.optional(), witnessName: z.string().trim().max(120).optional(), witnessMobile: mobile.optional(), relationshipToCustomer: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(1000).optional(), idempotencyKey: idempotencyKey.optional(),
}).strict().superRefine((value, context) => {
  if (value.status === "active" && !value.grantedByName) context.addIssue({ code: z.ZodIssueCode.custom, path: ["grantedByName"], message: "Granter name is required for active consent" });
  if (value.status === "active" && !value.grantedAt) context.addIssue({ code: z.ZodIssueCode.custom, path: ["grantedAt"], message: "Grant time is required for active consent" });
  if (value.expiresAt && value.grantedAt && value.expiresAt <= value.grantedAt) context.addIssue({ code: z.ZodIssueCode.custom, path: ["expiresAt"], message: "Expiry must be after consent grant" });
  if (value.expiresAt && !value.grantedAt) context.addIssue({ code: z.ZodIssueCode.custom, path: ["grantedAt"], message: "Grant time is required when expiry is set" });
});
export const consentActivationSchema = z.object({ grantedByName: z.string().trim().min(2).max(120), grantedAt: dateTimeInput, expiresAt: dateTimeInput.optional(), reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict()
  .refine((value) => !value.expiresAt || value.expiresAt > value.grantedAt, { message: "Expiry must be after consent grant", path: ["expiresAt"] });
export const consentRevokeSchema = z.object({ reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict();
export const ewayBillSchema = z.object({
  ewayBillNumber: z.string().trim().min(8).max(30).regex(/^[a-zA-Z0-9-]+$/).transform((v) => v.toUpperCase()), shipmentId: objectId.optional(), invoiceId: objectId.optional(), branchId: objectId,
  documentNumber: z.string().trim().max(100).optional(), documentType: z.string().trim().max(80).optional(), validFrom: z.string().date(), validUntil: z.string().date(), transporterName: z.string().trim().max(160).optional(), transporterId: z.string().trim().max(80).optional(), vehicleNumber: z.string().trim().max(40).optional(),
  transportMode: z.enum(["road", "rail", "air", "ship"]).optional(), consignorGstin: z.string().trim().regex(/^[0-9a-zA-Z]{15}$/, "GSTIN must contain 15 letters/numbers").transform((value) => value.toUpperCase()).optional(), consigneeGstin: z.string().trim().regex(/^[0-9a-zA-Z]{15}$/, "GSTIN must contain 15 letters/numbers").transform((value) => value.toUpperCase()).optional(),
  placeOfDispatch: z.string().trim().max(160).optional(), placeOfDelivery: z.string().trim().max(160).optional(), status: z.enum(["active", "generated"]).default("active"),
  distanceKm: z.coerce.number().min(0).max(100000).optional(), declaredValue: money.optional(), notes: z.string().trim().max(2000).optional(), idempotencyKey: idempotencyKey.optional(),
}).strict().refine((value) => value.validUntil >= value.validFrom, { message: "Expiry cannot precede the valid-from date", path: ["validUntil"] });
export const ewayBillStatusSchema = z.object({ status: z.enum(["cancelled"]), reason: z.string().trim().min(5).max(1000) }).strict();
export const ewayBillTransitionSchema = z.object({ status: z.enum(["generated", "active", "in_transit", "delivered", "cancelled"]), reason: z.string().trim().min(5).max(1000), idempotencyKey }).strict();
export const documentAttachmentSchema = z.object({
  entityType: z.string().trim().min(2).max(80), entityId: objectId, branchId: objectId.optional(), kind: z.enum(["document", "pod", "signature", "photo", "consent", "other"]),
  originalName: z.string().trim().min(1).max(240), mimeType: z.string().trim().regex(/^(image\/(jpeg|png|webp)|application\/pdf)$/, "Only JPEG, PNG, WebP or PDF files are accepted"), sizeBytes: z.coerce.number().int().min(1).max(25_000_000), storageKey: z.string().trim().max(500).optional(), sha256: z.string().trim().regex(/^[a-f\d]{64}$/i).optional(),
}).strict();
export const documentListSchema = z.object({ entityType: z.string().trim().min(2).max(80), entityId: objectId }).strict();
export const scanSessionCreateSchema = z.object({ branchId: objectId, mode: z.enum(["inbound", "bag", "manifest", "receipt", "drs", "handover", "delivery", "booking", "tracking"]), deviceId: z.string().trim().max(100).optional(), idempotencyKey: idempotencyKey.optional() }).strict();
export const scanSessionStatusSchema = z.object({ status: z.enum(["active", "paused", "ended"]), reason: z.string().trim().max(1000).optional() }).strict();
export const scanBulkItemSchema = z.object({ sessionId: objectId, code: z.string().trim().min(3).max(80), action: z.string().trim().min(2).max(60), branchId: objectId, idempotencyKey, payload: z.record(z.unknown()).optional() }).strict();
export const scanReceiptFinalizeSchema = z.object({ manifestId: objectId, damagedAwbs: z.array(z.string().trim().min(3).max(80)).max(100000).default([]), notes: z.string().trim().max(2000).optional(), idempotencyKey }).strict();
export const scanItemRemoveSchema = z.object({ reason: z.string().trim().min(5).max(1000) }).strict();
export const appReleaseSchema = z.object({
  version: semanticVersion, buildNumber: z.coerce.number().int().min(1).max(1000000000), channel: z.enum(["stable", "beta"]).default("stable"),
  minimumVersion: semanticVersion, releaseNotes: z.string().trim().min(5).max(5000), downloadUrl: z.string().trim().url().max(500).refine((value) => new URL(value).protocol === "https:", "Download URL must use HTTPS").optional().or(z.literal("")),
  active: z.boolean().default(true), forced: z.boolean().default(false), rolloutPercentage: z.coerce.number().int().min(0).max(100).default(100), publishedAt: dateTimeInput.optional(), reason: z.string().trim().min(5).max(1000), idempotencyKey: idempotencyKey.optional(),
}).strict();
export const appReleaseStatusSchema = z.object({ status: z.enum(["active", "inactive"]), reason: z.string().trim().min(5).max(1000) }).strict();
export const appVersionQuerySchema = z.object({
  currentVersion: semanticVersion, buildNumber: z.coerce.number().int().min(1).max(1000000000).optional(),
  channel: z.enum(["stable", "beta"]).default("stable"), rolloutId: z.string().trim().min(8).max(80).regex(/^[a-zA-Z0-9:_-]+$/).optional(),
}).strict();

export const drsBlankSchema = z.object({ branchId: objectId, date: z.string().date().optional(), rows: z.coerce.number().int().min(1).max(100).default(25) }).strict();

export const activeLocationSchema = z.object({ branchId: objectId.nullable() }).strict();
export const notificationListSchema = z.object({
  read: z.enum(["all", "unread", "read"]).default("all"), type: z.string().trim().max(100).optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).optional(), q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(30),
}).strict();
export const notificationReadSchema = z.object({ read: z.boolean().default(true) }).strict();

export const adminListSchema = z.object({
  id: objectId.optional(), q: z.string().trim().max(100).optional(), status: z.string().trim().max(50).optional(),
  role: z.string().trim().max(50).optional(), branchId: objectId.optional(), customerId: objectId.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(5).max(100).default(25),
}).strict();

export const ledgerListSchema = adminListSchema.extend({ format: z.enum(["json", "csv", "pdf"]).default("json") }).strict();

export const ewayBillListSchema = adminListSchema.extend({
  format: z.enum(["json", "csv", "pdf"]).default("json"), from: z.string().date().optional(), to: z.string().date().optional(),
}).strict();
