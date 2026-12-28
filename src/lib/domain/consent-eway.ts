import { Branch } from "@/models/core";
import { Shipment } from "@/models/operations";
import { Invoice } from "@/models/finance";
import { EWayBillRecord, ThirdPartyConsent } from "@/models/extensions";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { consentActivationSchema, consentRevokeSchema, ewayBillListSchema, ewayBillSchema, ewayBillStatusSchema, ewayBillTransitionSchema, thirdPartyConsentSchema } from "@/lib/validation/schemas";
import { idempotentScan } from "@/lib/domain/idempotency";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { branchForMutation } from "@/lib/domain/masters";
import { createRegister, listRegister, visibleRecord } from "@/lib/domain/load-household";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { withTransaction } from "@/lib/db/transaction";
import { auditLog, notify } from "@/lib/security/audit";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { getSettings } from "@/lib/domain/settings";
import { anyBranchScope, scopeBranchIds } from "@/lib/domain/queries";

type Loose = Record<string, any>;
type EwayListInput = z.infer<typeof ewayBillListSchema>;
const istStart = (date: string) => new Date(`${date}T00:00:00+05:30`);
const istEnd = (date: string) => new Date(`${date}T23:59:59.999+05:30`);

export async function createThirdPartyConsent(input: z.infer<typeof thirdPartyConsentSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.consentManage);
  return createRegister(ThirdPartyConsent, input, actor, input.branchId, "ThirdPartyConsent", "third_party_consent.created", async (session) => {
    const branch = await Branch.findOne({ _id: input.branchId, active: true, archivedAt: { $exists: false } }).session(session).lean();
    if (!branch) throw new NotFoundError("Active branch");
    if (input.shipmentId) {
      const shipment = await Shipment.findById(input.shipmentId).session(session).lean();
      if (!shipment || ![String(shipment.originBranch), String(shipment.currentBranch), String(shipment.destinationBranch)].includes(input.branchId)) throw new ValidationError("Select a shipment linked to the consent branch");
    }
    const settings = await getSettings();
    const consentNumber = await nextFormattedNumber(settings.operations.consentPrefix, "third-party-consent", session);
    const grantedAt = input.grantedAt ? new Date(input.grantedAt) : undefined;
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : undefined;
    const status = input.status === "draft" ? "draft" : expiresAt && expiresAt.getTime() <= Date.now() ? "expired" : "active";
    return { consentNumber, shipment: input.shipmentId, branch: branch._id, customerName: input.customerName, customerMobile: input.customerMobile, providerName: input.providerName,
      purpose: input.purpose, scope: input.scope, grantedByName: input.grantedByName, grantedAt, expiresAt, status, witnessName: input.witnessName, witnessMobile: input.witnessMobile, relationshipToCustomer: input.relationshipToCustomer,
      history: [{ action: status === "draft" ? "draft_created" : "granted", at: new Date(), actor: actor.userId, reason: input.reason }] };
  });
}

export function effectiveConsentStatus(record: Loose, now = Date.now()) {
  if (record.status === "draft") return "draft";
  if (record.status === "revoked") return "revoked";
  if (record.status === "expired") return "expired";
  return record.expiresAt && new Date(record.expiresAt).getTime() <= now ? "expired" : "active";
}

function consentDto(record: Loose, now = Date.now()) {
  return { ...record, _id: String(record._id), status: effectiveConsentStatus(record, now), storedStatus: record.status };
}

export async function listThirdPartyConsents(actor: ActorContext, input: z.infer<typeof import("@/lib/validation/schemas").adminListSchema>) {
  assertPermission(actor, PERMISSIONS.consentView);
  const now = Date.now();
  const filterInput = { ...input, status: input.status === "active" || input.status === "expired" ? undefined : input.status };
  const extraFilters: Loose[] = [];
  if (input.status === "active") extraFilters.push({ status: "active", $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date(now) } }] });
  if (input.status === "expired") extraFilters.push({ $or: [{ status: "expired" }, { $and: [{ status: "active" }, { expiresAt: { $lte: new Date(now) } }] }] });
  const result = await listRegister(ThirdPartyConsent, actor, filterInput, ["branch"], ["consentNumber", "customerName", "customerMobile", "providerName"], "branch shipment", extraFilters);
  return { ...result, records: (result.records as Loose[]).map((record) => consentDto(record, now)) };
}

export async function activateThirdPartyConsent(id: string, input: z.infer<typeof consentActivationSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.consentManage);
  const initial = await ThirdPartyConsent.findById(id).select("branch").lean();
  if (!initial) throw new NotFoundError("Third-party consent");
  const branchId = String(initial.branch); await branchForMutation(actor, branchId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "third_party_consent", entityId: id, action: "activate", branchId, payload: input }, async (session) => {
    const record = await ThirdPartyConsent.findById(id).session(session);
    if (!record) throw new NotFoundError("Third-party consent");
    await branchForMutation(actor, branchId, session);
    if (record.status !== "draft") throw new ConflictError("Only a draft consent can be activated");
    const grantedAt = new Date(input.grantedAt); const expiresAt = input.expiresAt ? new Date(input.expiresAt) : undefined;
    if (expiresAt && expiresAt.getTime() <= Date.now()) throw new ValidationError("Consent expiry must be in the future when activating a draft");
    const updated = await ThirdPartyConsent.findOneAndUpdate({ _id: id, status: "draft" }, { $set: { status: "active", grantedByName: input.grantedByName, grantedAt, expiresAt, revocationReason: undefined }, $push: { history: { action: "granted", at: new Date(), actor: actor.userId, reason: input.reason } } }, { new: true, session });
    if (!updated) throw new ConflictError("Consent changed concurrently");
    await auditLog(actor, { action: "third_party_consent.activated", entityType: "ThirdPartyConsent", entityId: id, oldValue: { status: "draft" }, newValue: { status: "active", grantedByName: input.grantedByName, grantedAt, expiresAt }, reason: input.reason, branchId }, session);
    return updated.toObject() as Loose;
  });
}

export async function revokeThirdPartyConsent(id: string, input: z.infer<typeof consentRevokeSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.consentManage);
  const initial = await ThirdPartyConsent.findById(id).select("branch").lean();
  if (!initial) throw new NotFoundError("Third-party consent");
  const branchId = String(initial.branch);
  await branchForMutation(actor, branchId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "third_party_consent", entityId: id, action: "revoke", branchId, payload: input }, async (session) => {
    const record = await ThirdPartyConsent.findById(id).session(session);
    if (!record) throw new NotFoundError("Third-party consent");
    await branchForMutation(actor, branchId, session);
    if (effectiveConsentStatus(record.toObject() as Loose) !== "active") throw new ConflictError("Only unexpired, active consent can be revoked");
    const updated = await ThirdPartyConsent.findOneAndUpdate({ _id: id, status: "active", ...(record.expiresAt ? { expiresAt: { $gt: new Date() } } : {}) }, { $set: { status: "revoked", revocationReason: input.reason }, $push: { history: { action: "revoked", at: new Date(), actor: actor.userId, reason: input.reason } } }, { new: true, session });
    if (!updated) throw new ConflictError("Consent changed concurrently");
    await auditLog(actor, { action: "third_party_consent.revoked", entityType: "ThirdPartyConsent", entityId: id, oldValue: { status: "active" }, newValue: { status: "revoked" }, reason: input.reason, branchId }, session);
    return updated.toObject() as Loose;
  });
}

export async function createEWayBill(input: z.infer<typeof ewayBillSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ewayBillManage);
  return createRegister(EWayBillRecord, input, actor, input.branchId, "EWayBillRecord", "eway_bill.created", async (session) => {
    const settings = await getSettings();
    if (!settings.ewayBill.enabled) throw new ValidationError("The manual E-Way Bill register is disabled in Settings");
    const branch = await Branch.findOne({ _id: input.branchId, active: true, archivedAt: { $exists: false } }).session(session).lean();
    if (!branch) throw new NotFoundError("Active branch");
    if (input.shipmentId) {
      const shipment = await Shipment.findById(input.shipmentId).session(session).lean();
      if (!shipment || ![String(shipment.originBranch), String(shipment.currentBranch), String(shipment.destinationBranch)].includes(input.branchId)) throw new ValidationError("Select a shipment linked to the E-Way Bill branch");
    }
    if (input.invoiceId) {
      const invoice = await Invoice.findById(input.invoiceId).session(session).lean();
      if (!invoice) throw new NotFoundError("Invoice");
      const customer = await (await import("@/models/core")).Customer.findById(invoice.customer).session(session).lean();
      if (!customer || String(customer.homeBranch) !== input.branchId) throw new ValidationError("Invoice and E-Way Bill branches do not match");
    }
    const validFrom = istStart(input.validFrom); const validUntil = istEnd(input.validUntil);
    const status = validUntil.getTime() <= Date.now() ? "expired" : input.status;
    const record = { ewayBillNumber: input.ewayBillNumber, shipment: input.shipmentId, invoice: input.invoiceId, branch: branch._id, documentNumber: input.documentNumber, documentType: input.documentType,
      validFrom, validUntil, status, transporterName: input.transporterName, transporterId: input.transporterId, vehicleNumber: input.vehicleNumber?.toUpperCase(), transportMode: input.transportMode,
      consignorGstin: input.consignorGstin, consigneeGstin: input.consigneeGstin, placeOfDispatch: input.placeOfDispatch, placeOfDelivery: input.placeOfDelivery, distanceKm: input.distanceKm, declaredValue: input.declaredValue,
      notes: input.notes, version: 0, history: [{ action: "registered", at: new Date(), actor: actor.userId, reason: "Manual E-Way Bill register entry; no external GST validation performed" }] };
    return record;
  }, async (record, session) => {
    const settings = await getSettings();
    const validUntil = new Date(record.validUntil);
    const status = effectiveEWayBillStatus(record);
    if (validUntil.getTime() <= Date.now() + settings.ewayBill.expiryAlertDays * 86400000) {
      await notify({ branchId: input.branchId, type: "eway_bill.expiry", severity: status === "expired" ? "critical" : "high", title: `E-Way Bill ${record.ewayBillNumber} ${status === "expired" ? "expired" : "expires soon"}`,
        body: `Manual register entry ${record.ewayBillNumber} requires authorized review. Valid until ${input.validUntil}. No external GST validation is implied.`, entityType: "EWayBillRecord", entityId: String(record._id), entityUrl: "/admin/eway-bills", dedupeKey: ewayAlertDedupeKey(record, status) }, session);
    }
  });
}

function ewayAlertDedupeKey(record: Loose, status: string) {
  return `eway:${String(record._id)}:expiry:${status}:${new Date(record.validUntil).toISOString()}`.slice(0, 160);
}

export function effectiveEWayBillStatus(record: Loose, now = Date.now()) {
  if (["cancelled", "delivered", "expired"].includes(record.status)) return record.status;
  if (new Date(record.validUntil).getTime() <= now) return "expired";
  return ["generated", "in_transit"].includes(record.status) ? record.status : "active";
}

function ewayDto(record: Loose, now = Date.now()) {
  const status = effectiveEWayBillStatus(record, now);
  const daysToExpiry = Math.ceil((new Date(record.validUntil).getTime() - now) / 86400000);
  return { ...record, _id: String(record._id), branch: record.branch?._id ? { _id: String(record.branch._id), name: record.branch.name, code: record.branch.code, city: record.branch.city } : record.branch ? String(record.branch) : null,
    shipment: record.shipment?._id ? { _id: String(record.shipment._id), awbNumber: record.shipment.awbNumber } : record.shipment ? String(record.shipment) : null,
    invoice: record.invoice?._id ? { _id: String(record.invoice._id), invoiceNumber: record.invoice.invoiceNumber } : record.invoice ? String(record.invoice) : null,
    status, storedStatus: record.status, daysToExpiry };
}

export async function listEWayBills(actor: ActorContext, input: EwayListInput) {
  assertPermission(actor, PERMISSIONS.ewayBillView);
  const now = new Date();
  const filterInput = { ...input, status: input.status === "expired" || input.status === "active" ? undefined : input.status };
  const extraFilters: Loose[] = [];
  if (input.status === "expired") extraFilters.push({ $or: [{ status: "expired" }, { $and: [{ status: { $in: ["active", "generated", "in_transit"] } }, { validUntil: { $lte: now } }] }] });
  if (input.status === "active") extraFilters.push({ status: { $in: ["active", "generated", "in_transit"] }, validUntil: { $gt: now } });
  if (input.from) extraFilters.push({ validFrom: { $gte: istStart(input.from) } });
  if (input.to) extraFilters.push({ validUntil: { $lte: istEnd(input.to) } });
  const exporting = input.format !== "json";
  const result = await listRegister(EWayBillRecord, actor, { ...filterInput, limit: exporting ? 5000 : input.limit, page: exporting ? 1 : input.page }, ["branch"], ["ewayBillNumber", "documentNumber", "vehicleNumber", "transporterName"], "branch shipment invoice", extraFilters);
  const mapped = (result.records as Loose[]).map((record) => ewayDto(record, now.getTime()));
  return { ...result, records: mapped, truncated: exporting && result.total > mapped.length };
}

export async function transitionEWayBill(id: string, input: z.infer<typeof ewayBillTransitionSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ewayBillManage);
  const initial = await EWayBillRecord.findById(id).select("branch").lean();
  if (!initial) throw new NotFoundError("E-Way Bill record");
  const branchId = String(initial.branch); await branchForMutation(actor, branchId);
  return idempotentScan({ actor, idempotencyKey: input.idempotencyKey, entityType: "eway_bill", entityId: id, action: "status", branchId, payload: input }, async (session) => {
    const record = await EWayBillRecord.findById(id).session(session);
    if (!record) throw new NotFoundError("E-Way Bill record");
    await branchForMutation(actor, branchId, session);
    const allowed: Record<string, string[]> = { active: ["generated", "in_transit", "cancelled"], generated: ["active", "in_transit", "cancelled"], in_transit: ["delivered", "cancelled"], delivered: [], expired: [], cancelled: [] };
    if (!allowed[record.status]?.includes(input.status)) throw new ConflictError(`Cannot move E-Way Bill from ${record.status} to ${input.status}`);
    if (effectiveEWayBillStatus(record.toObject() as Loose) === "expired" && input.status !== "cancelled") throw new ConflictError("An expired E-Way Bill cannot continue its transport workflow");
    const updated = await EWayBillRecord.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, { $set: { status: input.status }, $push: { history: { action: input.status, at: new Date(), actor: actor.userId, reason: input.reason } }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("E-Way Bill changed concurrently");
    await auditLog(actor, { action: `eway_bill.${input.status}`, entityType: "EWayBillRecord", entityId: id, oldValue: { status: record.status }, newValue: { status: input.status }, reason: input.reason, branchId }, session);
    return updated.toObject() as Loose;
  });
}

export async function cancelEWayBill(id: string, input: z.infer<typeof ewayBillStatusSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ewayBillManage);
  return withTransaction(async (session) => {
    const record = await EWayBillRecord.findById(id).session(session);
    if (!record) throw new NotFoundError("E-Way Bill record");
    await branchForMutation(actor, String(record.branch), session);
    if (record.status === "cancelled") throw new ConflictError("E-Way Bill is already cancelled");
    const updated = await EWayBillRecord.findOneAndUpdate({ _id: id, status: record.status, version: record.version }, { $set: { status: "cancelled" }, $push: { history: { action: "cancelled", at: new Date(), actor: actor.userId, reason: input.reason } }, $inc: { version: 1 } }, { new: true, session });
    if (!updated) throw new ConflictError("E-Way Bill changed concurrently");
    await auditLog(actor, { action: "eway_bill.cancelled", entityType: "EWayBillRecord", entityId: id, oldValue: { status: record.status }, newValue: { status: "cancelled" }, reason: input.reason, branchId: String(record.branch) }, session);
    return updated;
  });
}

export async function runEWayBillExpiryAlerts(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ewayBillManage);
  const settings = await getSettings();
  const threshold = new Date(Date.now() + settings.ewayBill.expiryAlertDays * 86400000);
  const ids = await scopeBranchIds(actor);
  const candidates = await EWayBillRecord.find({ ...anyBranchScope(ids, ["branch"]), status: { $in: ["active", "generated", "in_transit"] }, validUntil: { $lte: threshold } }).limit(5000).lean();
  let alerts = 0; let expired = 0;
  for (const candidate of candidates) {
    let outcome: { expired: boolean } | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        outcome = await withTransaction(async (session) => {
      // Re-read and compare-and-set inside the transaction. A concurrent cancel,
      // expiry, or alert runner must not produce a stale notification.
      const record = await EWayBillRecord.findOne({ _id: candidate._id, status: { $in: ["active", "generated", "in_transit"] }, validUntil: { $lte: threshold } }).session(session);
      if (!record) return null;
      const isExpired = record.validUntil.getTime() <= Date.now();
      if (isExpired) {
        const updated = await EWayBillRecord.findOneAndUpdate({ _id: record._id, status: record.status, version: record.version }, { $set: { status: "expired" }, $push: { history: { action: "expired", at: new Date(), actor: actor.userId, reason: "Validity date elapsed during register alert check" } }, $inc: { version: 1 } }, { new: true, session });
        if (!updated) return null;
        await auditLog(actor, { action: "eway_bill.expired", entityType: "EWayBillRecord", entityId: String(record._id), oldValue: { status: record.status }, newValue: { status: "expired" }, reason: "Validity date elapsed during register alert check", branchId: String(record.branch) }, session);
      }
      const status = isExpired ? "expired" : record.status;
      await notify({ branchId: String(record.branch), type: "eway_bill.expiry", severity: isExpired ? "critical" : "high", title: `E-Way Bill ${record.ewayBillNumber} ${isExpired ? "expired" : "expires soon"}`,
        body: `Review manual E-Way Bill ${record.ewayBillNumber}; valid until ${record.validUntil.toISOString()}. No external GST validation is implied.`, entityType: "EWayBillRecord", entityId: String(record._id), entityUrl: "/admin/eway-bills", dedupeKey: ewayAlertDedupeKey(record, status) }, session);
        return { expired: isExpired };
        });
        break;
      } catch (error: unknown) {
        const duplicate = typeof error === "object" && error && "code" in error && error.code === 11000;
        if (attempt === 0 && duplicate) continue;
        throw error;
      }
    }
    if (outcome) {
      alerts += 1;
      if (outcome.expired) expired += 1;
    }
  }
  return { alerts, expired, threshold };
}

export function ewayBillCsv(rows: Loose[]): string {
  const columns = ["ewayBillNumber", "documentNumber", "documentType", "status", "validFrom", "validUntil", "vehicleNumber", "transportMode", "transporterName", "transporterId", "consignorGstin", "consigneeGstin", "placeOfDispatch", "placeOfDelivery", "distanceKm", "declaredValue", "branch"];
  const cell = (value: unknown) => { let text = value instanceof Date ? value.toISOString() : String(value ?? ""); if (/^[=+\-@]/.test(text)) text = `'${text}`; return `"${text.replace(/"/g, '""')}"`; };
  return `\uFEFF${columns.map(cell).join(",")}\r\n${rows.map((row) => columns.map((column) => cell(column === "branch" ? row.branch?.code ?? row.branch : row[column])).join(",")).join("\r\n")}`;
}

export async function getEWayBill(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.ewayBillView);
  const record = await visibleRecord(EWayBillRecord, id, actor, ["branch"]);
  return ewayDto(record);
}
