import { z } from "zod";
import { SystemSetting } from "@/models/core";
import { ROLES, type ActorContext } from "@/types/domain";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { getSettings } from "@/lib/domain/settings";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog } from "@/lib/security/audit";
import { ValidationError } from "@/lib/domain/errors";

const visibility = z.enum(["required", "optional", "hidden"]);
const schemas = {
  company: z.object({ name: z.string().trim().min(2).max(140), shortName: z.string().trim().min(2).max(20), tagline: z.string().trim().max(240), phone: z.string().trim().max(30), supportPhone: z.string().trim().max(30), email: z.string().trim().email().max(160), address: z.string().trim().max(500), gstNumber: z.string().trim().max(30), cin: z.string().trim().max(50) }).strict(),
  website: z.object({ heroEyebrow: z.string().trim().max(160), heroTitle: z.string().trim().min(5).max(200), heroSubtitle: z.string().trim().min(10).max(1000), aboutTitle: z.string().trim().max(200), aboutBody: z.string().trim().max(5000), supportTitle: z.string().trim().max(200), supportBody: z.string().trim().max(2000), networkMessage: z.string().trim().max(3000), services: z.array(z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().min(5).max(2000), features: z.string().trim().max(1000) }).strict()).max(20), processSteps: z.array(z.object({ title: z.string().trim().min(2).max(120), description: z.string().trim().min(5).max(2000) }).strict()).max(20), faqs: z.array(z.object({ question: z.string().trim().min(5).max(300), answer: z.string().trim().min(5).max(3000) }).strict()).max(30) }).strict(),
  legal: z.object({ privacy: z.string().trim().min(20).max(20000), terms: z.string().trim().min(20).max(20000) }).strict(),
  bookingFields: z.object({ senderName: visibility.optional(), senderMobile: visibility.optional(), senderAddress: visibility.optional(), senderCityStatePin: visibility.optional(), receiverName: visibility.optional(), receiverMobile: visibility.optional(), receiverAddress: visibility.optional(), receiverCityStatePin: visibility.optional(), parcelCategory: visibility.optional(), packages: visibility.optional(), actualWeight: visibility.optional(), dimensions: visibility.optional(), declaredValue: visibility.optional(), serviceType: visibility.optional(), paymentType: visibility.optional(), codAmount: visibility.optional(), creditCustomer: visibility.optional(), pickupAddress: visibility.optional(), specialInstructions: visibility.optional(), internalNotes: visibility.optional() }).strict(),
  operations: z.object({ volumetricDivisor: z.coerce.number().int().min(1).max(100000).optional(), defaultActualWeight: z.coerce.number().positive().max(10000).optional(), allowLooseDispatch: z.boolean().optional(), customBagTypes: z.array(z.string().trim().min(2).max(50)).max(50).optional(), awbPrefix: z.string().regex(/^[A-Z0-9-]{2,20}$/).optional(), bagPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), manifestPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), runPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), returnPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), loadPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), householdPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), consentPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), ewayPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), ledgerPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), cashBookPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), scanPrefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional() }).strict(),
  delivery: z.object({ maxDeliveryAttempts: z.coerce.number().int().min(1).max(20).optional(), reattemptIntervalHours: z.coerce.number().min(0).max(720).optional(), maxBranchHoldHours: z.coerce.number().min(1).max(720).optional(), returnTrigger: z.enum(["manual", "failed_attempt", "after_max_attempts", "never"]).optional(), returnRequiresCustomerApproval: z.boolean().optional(), overrideRoles: z.array(z.enum(ROLES)).min(1).optional(), proof: z.object({ recipientName: z.literal(true), signature: z.boolean(), photo: z.boolean(), otp: z.boolean() }).strict().optional(), failedReasons: z.array(z.string().trim().min(3).max(150)).min(1).max(50).optional() }).strict(),
  invoicing: z.object({ enabled: z.boolean().optional(), prefix: z.string().regex(/^[A-Z0-9-]{2,30}$/).optional(), financialYearBased: z.boolean().optional(), dueDays: z.coerce.number().int().min(0).max(365).optional(), taxLabel: z.string().trim().min(1).max(30).optional(), defaultTaxRate: z.coerce.number().min(0).max(100).optional(), invoiceNotes: z.string().trim().max(2000).optional() }).strict(),
  householdGoods: z.object({ enabled: z.boolean().optional(), baseCharge: z.coerce.number().min(0).max(100000000).optional(), packingCharge: z.coerce.number().min(0).max(100000000).optional(), storageChargePerDay: z.coerce.number().min(0).max(100000000).optional(), maxDeclaredValue: z.coerce.number().positive().max(100000000).optional(), allowedCategories: z.array(z.string().trim().min(2).max(80)).max(100).optional() }).strict(),
  ewayBill: z.object({ enabled: z.boolean().optional(), expiryAlertDays: z.coerce.number().int().min(0).max(365).optional() }).strict(),
} as const;

export async function updateSystemSetting(key: keyof typeof schemas, value: unknown, reason: string, actor: ActorContext) {
  assertPermission(actor, key === "company" || key === "website" || key === "legal" ? PERMISSIONS.contentManage : PERMISSIONS.settingsManage);
  const parsed = schemas[key].safeParse(value);
  if (!parsed.success) throw new ValidationError("Setting value is invalid", parsed.error.flatten());
  return withTransaction(async (session) => {
    const old = await SystemSetting.findOne({ key }).session(session).lean();
    const record = await SystemSetting.findOneAndUpdate({ key }, { $set: { value: parsed.data, category: "configuration", updatedBy: actor.userId } }, { new: true, upsert: true, session });
    await auditLog(actor, { action: "settings.updated", entityType: "SystemSetting", entityId: key, oldValue: old?.value, newValue: parsed.data, reason }, session);
    return record;
  });
}

export async function getEditableSettings(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.settingsManage);
  return getSettings();
}
