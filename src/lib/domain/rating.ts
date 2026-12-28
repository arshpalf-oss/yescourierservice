import { Branch, Customer, CustomerRateCard, RateCard } from "@/models/core";
import type { ActorContext } from "@/types/domain";
import type { customerRateCardSchema, rateCardSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { assertAssignedBranchAccess } from "@/lib/auth/scope";
import { auditLog } from "@/lib/security/audit";
import { withTransaction } from "@/lib/db/transaction";

function mapRateCard(input: z.infer<typeof rateCardSchema>) {
  const { originBranchId, destinationBranchId, validFrom, validUntil, reason, ...values } = input;
  return { ...values, originBranch: originBranchId, destinationBranch: destinationBranchId, validFrom: validFrom ? new Date(validFrom) : undefined, validUntil: validUntil ? new Date(validUntil) : undefined, reason };
}
async function assertRateCardAccess(actor: ActorContext, card: { originBranch?: unknown; destinationBranch?: unknown }, activeOnly = false) {
  const ids = [card.originBranch, card.destinationBranch].filter(Boolean).map(String);
  if (!ids.length) {
    if (!["super_admin", "national_operations"].includes(actor.role)) throw new ForbiddenError("Global rate cards require global operations scope");
    return;
  }
  const branches = await Branch.find({ _id: { $in: ids }, ...(activeOnly ? { active: true } : {}) }).select("region").lean();
  if (branches.length !== new Set(ids).size) throw new NotFoundError(activeOnly ? "Active rate-card branch" : "Rate-card branch");
  branches.forEach((branch) => assertAssignedBranchAccess(actor, branch));
}

function validateRate(input: z.infer<typeof rateCardSchema>) {
  if (input.validFrom && input.validUntil && input.validUntil < input.validFrom) throw new ValidationError("Rate validity end cannot precede start");
  if (input.codSurchargeType === "percent" && input.codSurchargeValue > 100) throw new ValidationError("COD percentage cannot exceed 100");
  if (input.discountType === "percent" && input.discountValue > 100) throw new ValidationError("Discount percentage cannot exceed 100");
  const slabs = input.weightSlabs.map((slab) => slab.upToKg);
  if (new Set(slabs).size !== slabs.length) throw new ValidationError("Weight slab upper bounds must be unique");
}

export async function createRateCard(input: z.infer<typeof rateCardSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.rateCardManage); validateRate(input);
  const { reason, ...values } = mapRateCard(input);
  await assertRateCardAccess(actor, values, true);
  const card = await RateCard.create(values);
  await auditLog(actor, { action: "rate_card.created", entityType: "RateCard", entityId: String(card._id), newValue: { code: card.code, name: card.name, weightSlabs: card.weightSlabs }, reason });
  return card;
}

export async function updateRateCard(id: string, input: z.infer<typeof rateCardSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.rateCardManage); validateRate(input);
  const old = await RateCard.findById(id).lean(); if (!old) throw new NotFoundError("Rate card");
  await assertRateCardAccess(actor, old);
  const { reason, ...values } = mapRateCard(input);
  if (values.originBranch || values.destinationBranch) await assertRateCardAccess(actor, values, true);
  await assertRateCardAccess(actor, { originBranch: values.originBranch ?? old.originBranch, destinationBranch: values.destinationBranch ?? old.destinationBranch });
  const card = await RateCard.findOneAndUpdate({ _id: id }, { $set: values }, { new: true });
  if (!card) throw new NotFoundError("Rate card");
  await auditLog(actor, { action: "rate_card.updated", entityType: "RateCard", entityId: id, oldValue: { code: old.code, weightSlabs: old.weightSlabs, active: old.active }, newValue: { code: card.code, weightSlabs: card.weightSlabs, active: card.active }, reason });
  return card;
}

export async function archiveRateCard(id: string, reason: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.rateCardManage);
  const old = await RateCard.findById(id).lean(); if (!old) throw new NotFoundError("Rate card");
  await assertRateCardAccess(actor, old);
  const card = await RateCard.findOneAndUpdate({ _id: id }, { $set: { active: false, archivedAt: new Date() } }, { new: true });
  if (!card) throw new NotFoundError("Rate card");
  await CustomerRateCard.updateMany({ rateCard: id }, { $set: { active: false } });
  await auditLog(actor, { action: "rate_card.archived", entityType: "RateCard", entityId: id, oldValue: { active: true }, newValue: { active: false }, reason });
  return card;
}

export async function assignCustomerRateCard(input: z.infer<typeof customerRateCardSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.rateCardManage);
  return withTransaction(async (session) => {
    const [customer, card] = await Promise.all([Customer.findOne({ _id: input.customerId, archivedAt: { $exists: false } }).session(session).lean(), RateCard.findOne({ _id: input.rateCardId, active: true }).session(session).lean()]);
    if (!customer || !card) throw new NotFoundError("Active customer or rate card");
    const homeBranch = await Branch.findById(customer.homeBranch).select("region").session(session).lean();
    if (!homeBranch) throw new NotFoundError("Customer home branch");
    assertAssignedBranchAccess(actor, homeBranch);
    await assertRateCardAccess(actor, card);
    const link = await CustomerRateCard.findOneAndUpdate({ customer: customer._id, rateCard: card._id }, { $set: { priority: input.priority, active: true, validFrom: input.validFrom, validUntil: input.validUntil } }, { new: true, upsert: true, session });
    await auditLog(actor, { action: "customer_rate_card.assigned", entityType: "CustomerRateCard", entityId: String(link._id), newValue: { customer: customer.customerCode, rateCard: card.code, priority: input.priority }, reason: input.reason }, session);
    return link;
  });
}
