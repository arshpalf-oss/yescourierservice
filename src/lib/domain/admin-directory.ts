import { Types, type PipelineStage } from "mongoose";
import { Branch, CreditAccount, Customer, CustomerRateCard, RateCard, Region, Route, User, Vehicle } from "@/models/core";
import { Shipment } from "@/models/operations";
import { AdminAuditLog } from "@/models/admin";
import { CashCollection, Invoice, Remittance } from "@/models/finance";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { adminListSchema } from "@/lib/validation/schemas";
import { assertPermission, canViewCustomerFinance, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { NotFoundError } from "@/lib/domain/errors";
import { anyBranchScope, authorizedScopeBranchIds, emptyScopeFilter, listAccessibleBranches, scopeBranchIds } from "@/lib/domain/queries";
import { serialize } from "@/lib/serialize";

export type AdminListInput = z.infer<typeof adminListSchema>;
type Filter = Record<string, unknown>;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const search = (value: string | undefined, fields: string[]): Filter => value ? { $or: fields.map((field) => ({ [field]: new RegExp(escape(value), "i") })) } : {};
const combine = (conditions: Filter[]): Filter => {
  const present = conditions.filter((condition) => Object.keys(condition).length > 0);
  return present.length > 1 ? { $and: present } : present[0] ?? {};
};
const objectIds = (ids: string[]) => ids.map((id) => new Types.ObjectId(id));
const pageResult = <T>(rows: T[], total: number, input: AdminListInput) => serialize({ rows, total, page: input.page, pages: Math.ceil(total / input.limit) });

async function allowedBranch(actor: ActorContext, id: string | undefined) {
  if (!id) return;
  const branch = await Branch.findById(id).lean();
  if (!branch) throw new NotFoundError("Branch");
  assertBranchAccess(actor, branch);
}

export async function listLocations(actor: ActorContext, input: AdminListInput, locationType: "branch" | "hub") {
  assertPermission(actor, PERMISSIONS.networkView);
  const ids = await scopeBranchIds(actor);
  const filter = combine([
    anyBranchScope(ids, ["_id"]), { locationType },
    input.status === "archived" ? { archivedAt: { $exists: true } } : { archivedAt: { $exists: false } },
    input.status && ["active", "inactive"].includes(input.status) ? { active: input.status === "active" } : {},
    search(input.q, ["name", "code", "city", "state"]),
  ]);
  const [rows, total] = await Promise.all([
    Branch.find(filter).populate("region", "name code").select("name code locationType address city state pinCode contactPhone contactEmail operatingHours active capabilities region managerIds staffIds archivedAt createdAt")
      .sort({ active: -1, code: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Branch.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function listRoutes(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.networkView);
  const ids = await scopeBranchIds(actor);
  const filter = combine([
    anyBranchScope(ids, ["origin", "destination"]),
    input.status === "archived" ? { archivedAt: { $exists: true } } : { archivedAt: { $exists: false } },
    input.status && ["active", "inactive"].includes(input.status) ? { active: input.status === "active" } : {},
    search(input.q, ["code", "capacityNote", "operationalNotes"]),
  ]);
  const [rows, total] = await Promise.all([
    Route.find(filter).populate("origin destination", "name code city state region").populate("vehicle", "registrationNumber type").populate("reverseRoute", "code")
      .select("code origin destination active expectedTransitHours serviceDays vehicle capacityNote operationalNotes reverseRoute archivedAt createdAt")
      .sort({ active: -1, code: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Route.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function listRegions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkView);
  const filter: Filter = { archivedAt: { $exists: false } };
  if (!["super_admin", "national_operations"].includes(actor.role)) {
    if (actor.role === "regional_manager") filter._id = { $in: actor.regionIds };
    else {
      const regionIds = await Branch.find({ _id: { $in: actor.branchIds } }).distinct("region");
      filter._id = { $in: regionIds };
    }
  }
  return serialize(await Region.find(filter).populate("managerIds", "name email").select("name code states managerIds active createdAt").sort({ code: 1 }).limit(200).lean());
}

export async function listCustomersDirectory(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.customerView);
  const ids = await scopeBranchIds(actor);
  await allowedBranch(actor, input.branchId);
  const filter = combine([
    { archivedAt: { $exists: false } }, ids ? { homeBranch: { $in: ids } } : {},
    input.branchId ? { homeBranch: input.branchId } : {}, input.customerId ? { _id: input.customerId } : {},
    input.status ? { accountStatus: input.status } : {}, search(input.q, ["name", "customerCode", "company", "mobile", "city"]),
  ]);
  const canViewFinancials = canViewCustomerFinance(actor);
  const [rows, total] = await Promise.all([
    Customer.find(filter).populate("homeBranch", "name code city region").select(`customerCode name mobile email company gstNumber address city state pinCode type accountStatus homeBranch createdAt ${canViewFinancials ? "creditLimit codLimit outstandingBalance codOutstanding" : ""}`)
      .sort({ name: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function listCreditDirectory(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.financeView);
  const ids = await scopeBranchIds(actor);
  const customerFilter = combine([{ archivedAt: { $exists: false } }, ids ? { homeBranch: { $in: ids } } : {}, input.branchId ? { homeBranch: input.branchId } : {}, search(input.q, ["name", "customerCode", "company"])]);
  await allowedBranch(actor, input.branchId);
  const [customers, total] = await Promise.all([
    Customer.find(customerFilter).populate("homeBranch", "name code city").select("customerCode name company type accountStatus homeBranch").sort({ name: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Customer.countDocuments(customerFilter),
  ]);
  const accounts = await CreditAccount.find({ customer: { $in: customers.map((customer) => customer._id) } }).select("customer status creditLimit codLimit outstandingBalance codOutstanding version").lean();
  const accountMap = new Map(accounts.map((account) => [String(account.customer), account]));
  const rows = customers.map((customer) => ({ customer, account: accountMap.get(String(customer._id)) ?? null }));
  return pageResult(rows, total, input);
}

export async function listCollections(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.financeView);
  const ids = await scopeBranchIds(actor);
  await allowedBranch(actor, input.branchId);
  const filter = combine([ids ? { branch: { $in: ids } } : {}, input.branchId ? { branch: input.branchId } : {}, input.status ? { status: input.status } : {}, search(input.q, ["collectionNumber", "reference"])]);
  const [rows, total] = await Promise.all([
    CashCollection.find(filter).populate("branch", "name code city").populate("customer", "name customerCode").populate("shipment", "awbNumber").populate("invoice", "invoiceNumber")
      .select("collectionNumber branch customer shipment invoice amount paymentMode status reference reason collectedAt remittance createdAt")
      .sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    CashCollection.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function listRemittances(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.financeView);
  const ids = await scopeBranchIds(actor);
  await allowedBranch(actor, input.branchId);
  const filter = combine([ids ? { branch: { $in: ids } } : {}, input.branchId ? { branch: input.branchId } : {}, input.status ? { status: input.status } : {}, search(input.q, ["remittanceNumber", "reference"])]);
  const [rows, total] = await Promise.all([
    Remittance.find(filter).populate("branch", "name code city").populate("financeUser", "name").select("remittanceNumber branch financeUser amount collectionIds reference status notes createdAt")
      .sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    Remittance.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function listInvoices(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.financeView);
  const ids = await scopeBranchIds(actor);
  await allowedBranch(actor, input.branchId);
  const initial: Record<string, unknown>[] = [];
  if (input.status) initial.push({ $match: { status: input.status } });
  if (input.q) initial.push({ $match: { invoiceNumber: new RegExp(escape(input.q), "i") } });
  if (input.customerId) initial.push({ $match: { customer: new Types.ObjectId(input.customerId) } });
  const scope: Record<string, unknown> = {};
  if (ids) scope["customer.homeBranch"] = { $in: objectIds(ids) };
  if (input.branchId) scope["customer.homeBranch"] = new Types.ObjectId(input.branchId);
  const pipeline: Record<string, unknown>[] = [
    ...initial,
    { $lookup: { from: "customers", localField: "customer", foreignField: "_id", as: "customer" } },
    { $unwind: "$customer" },
    ...(Object.keys(scope).length ? [{ $match: scope }] : []),
    { $sort: { issueDate: -1, createdAt: -1 } },
    { $facet: {
      rows: [{ $skip: (input.page - 1) * input.limit }, { $limit: input.limit }, { $project: { invoiceNumber: 1, status: 1, issueDate: 1, dueDate: 1, subtotal: 1, taxTotal: 1, total: 1, amountPaid: 1, balance: 1, shipmentIds: 1, cancelledReason: 1, createdAt: 1, "customer._id": 1, "customer.customerCode": 1, "customer.name": 1, "customer.homeBranch": 1 } }],
      total: [{ $count: "count" }],
    } },
  ];
  const [result] = await Invoice.aggregate(pipeline as unknown as PipelineStage[]);
  const rows = result?.rows ?? [];
  const branchIds = [...new Set(rows.map((row: Record<string, unknown>) => String((row.customer as Record<string, unknown>)?.homeBranch ?? "")).filter(Boolean))];
  const branches = await Branch.find({ _id: { $in: branchIds } }).select("name code city").lean();
  const branchMap = new Map(branches.map((branch) => [String(branch._id), branch]));
  rows.forEach((row: Record<string, unknown>) => {
    const customer = row.customer as Record<string, unknown>;
    customer.homeBranch = branchMap.get(String(customer.homeBranch)) ?? null;
  });
  return pageResult(rows, Number(result?.total?.[0]?.count ?? 0), input);
}

export async function listUsers(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.userManage);
  const conditions: Filter[] = [];
  if (actor.role !== "super_admin") conditions.push({ role: { $nin: ["super_admin", "national_operations"] } });
  if (!["super_admin", "national_operations"].includes(actor.role)) {
    const ids = await authorizedScopeBranchIds(actor);
    const regionIds = actor.role === "regional_manager" ? actor.regionIds : [];
    if (!ids?.length && !regionIds.length) conditions.push(emptyScopeFilter());
    else conditions.push({ $and: [
      { $or: [{ branchIds: { $elemMatch: { $in: ids ?? [] } } }, ...(regionIds.length ? [{ regionIds: { $elemMatch: { $in: regionIds } } }] : [])] },
      { branchIds: { $not: { $elemMatch: { $nin: ids ?? [] } } } },
      { regionIds: { $not: { $elemMatch: { $nin: regionIds } } } },
    ] });
  }
  if (input.status) conditions.push({ active: input.status === "active" });
  if (input.role) conditions.push({ role: input.role });
  conditions.push(search(input.q, ["name", "email", "phone"]));
  const filter = combine(conditions);
  const [rows, total] = await Promise.all([
    User.find(filter).populate("branchIds", "name code city").populate("regionIds", "name code").select("-passwordHash -tokenVersion")
      .sort({ active: -1, name: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    User.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function accessOptions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.userManage);
  const branches = await listAccessibleBranches(actor, undefined, false, true);
  const global = ["super_admin", "national_operations"].includes(actor.role);
  const regionScope = global ? {} : actor.role === "regional_manager" ? { _id: { $in: actor.regionIds } } : emptyScopeFilter();
  const regions = await Region.find({ ...regionScope, active: true, archivedAt: { $exists: false } }).select("name code").sort({ code: 1 }).limit(500).lean();
  return serialize({ branches: branches.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })), regions: regions.map((region) => ({ _id: String(region._id), name: region.name, code: region.code })) });
}

function rateCardScope(ids: string[] | null): Filter {
  if (!ids) return {};
  if (!ids.length) return emptyScopeFilter();
  return { $and: [
    { $or: [{ originBranch: { $in: ids } }, { destinationBranch: { $in: ids } }, { originBranch: { $exists: false }, destinationBranch: { $exists: false } }] },
    { $nor: [{ originBranch: { $exists: true, $nin: ids } }, { destinationBranch: { $exists: true, $nin: ids } }] },
  ] };
}

export async function listRateCards(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.rateCardManage);
  const ids = await scopeBranchIds(actor);
  const scope = rateCardScope(ids);
  const filter = combine([scope, input.status === "archived" ? { archivedAt: { $exists: true } } : { archivedAt: { $exists: false } }, input.status && ["active", "inactive"].includes(input.status) ? { active: input.status === "active" } : {}, search(input.q, ["name", "code", "zone", "originCity", "destinationCity"])]);
  const [rows, total] = await Promise.all([
    RateCard.find(filter).populate("originBranch destinationBranch", "name code city").select("name code active priority originBranch destinationBranch originCity destinationCity zone serviceType weightSlabs volumetricDivisor minimumCharge serviceCharge codSurchargeType codSurchargeValue handlingSurcharge additionalKgPrice discountType discountValue validFrom validUntil archivedAt")
      .sort({ active: -1, priority: -1, code: 1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    RateCard.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function rateCardOptions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.rateCardManage);
  const ids = await scopeBranchIds(actor);
  const customerFilter = combine([{ archivedAt: { $exists: false } }, ids ? { homeBranch: { $in: ids } } : {}]);
  const [customers, cards] = await Promise.all([
    Customer.find(customerFilter).select("name customerCode homeBranch").sort({ name: 1 }).limit(200).lean(),
    RateCard.find({ ...rateCardScope(ids), active: true, archivedAt: { $exists: false } }).select("name code").sort({ code: 1 }).limit(200).lean(),
  ]);
  const rawLinks = await CustomerRateCard.find({ active: true, customer: { $in: customers.map((customer) => customer._id) } }).populate("customer", "customerCode name").populate("rateCard", "code name originBranch destinationBranch").select("customer rateCard priority validFrom validUntil").sort({ priority: 1 }).limit(200).lean();
  const links = rawLinks.filter((link) => {
    if (!ids) return true;
    if (!ids.length) return false;
    const card = link.rateCard as unknown as { originBranch?: unknown; destinationBranch?: unknown } | null;
    if (!card) return false;
    const references = [card.originBranch, card.destinationBranch].filter(Boolean).map(String);
    return !references.length || references.every((id) => ids.includes(id));
  });
  return serialize({ customers, cards, links });
}

export async function listAuditEntries(actor: ActorContext, input: AdminListInput) {
  assertPermission(actor, PERMISSIONS.auditView);
  const ids = await scopeBranchIds(actor);
  const scope = ids ? { $or: [{ branch: { $in: ids } }, ...(actor.regionIds.length ? [{ region: { $in: actor.regionIds } }] : [])] } : {};
  const filter = combine([scope, search(input.q, ["action", "entityType", "entityId", "correlationId", "actor.name"])]);
  const [rows, total] = await Promise.all([
    AdminAuditLog.find(filter).populate("branch", "name code").populate("region", "name code").select("actor branch region action entityType entityId reason correlationId createdAt")
      .sort({ createdAt: -1 }).skip((input.page - 1) * input.limit).limit(input.limit).lean(),
    AdminAuditLog.countDocuments(filter),
  ]);
  return pageResult(rows, total, input);
}

export async function getAuditEntry(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.auditView);
  const entry = await AdminAuditLog.findById(id).populate("branch", "name code region").populate("region", "name code").lean();
  if (!entry) throw new NotFoundError("Audit entry");
  const ids = await scopeBranchIds(actor);
  const branchId = String((entry.branch as unknown as { _id?: unknown })?._id ?? entry.branch ?? "");
  const regionId = String((entry.region as unknown as { _id?: unknown })?._id ?? entry.region ?? "");
  if (ids && !ids.includes(branchId) && !(actor.role === "regional_manager" && actor.regionIds.includes(regionId))) throw new NotFoundError("Audit entry");
  return serialize(entry);
}

export async function invoiceShipmentOptions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.invoiceManage);
  const ids = await scopeBranchIds(actor);
  const rows = await Customer.aggregate([
    { $match: { archivedAt: { $exists: false }, ...(ids ? { homeBranch: { $in: objectIds(ids) } } : {}) } },
    { $lookup: {
      from: Shipment.collection.name,
      let: { customerId: { $toString: "$_id" } },
      pipeline: [
        { $match: { $expr: { $eq: ["$customerAccountSnapshot.customerId", "$$customerId"] }, "paymentSnapshot.paymentType": "credit", invoice: null, currentStatus: { $ne: "cancelled" } } },
        { $sort: { bookingDate: -1 } }, { $limit: 200 },
        { $project: { awbNumber: 1, bookingDate: 1, total: "$pricingSnapshot.total" } },
      ],
      as: "shipments",
    } },
    { $unwind: "$shipments" }, { $sort: { "shipments.bookingDate": -1 } }, { $limit: 200 },
    { $project: { _id: "$shipments._id", awbNumber: "$shipments.awbNumber", bookingDate: "$shipments.bookingDate", total: "$shipments.total", customerId: "$_id", customerCode: 1, customerName: "$name" } },
  ]) as { _id: unknown; awbNumber: string; bookingDate: Date; total?: number; customerId: unknown; customerCode: string; customerName: string }[];
  const customers = [...new Map(rows.map((row) => [String(row.customerId), { _id: String(row.customerId), customerCode: row.customerCode, name: row.customerName }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name));
  return serialize({
    shipments: rows.map((row) => ({ _id: String(row._id), awbNumber: row.awbNumber, bookingDate: row.bookingDate,
      total: Number(row.total ?? 0), customerId: String(row.customerId), customerCode: row.customerCode })),
    customers,
  });
}

export async function financeOptions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.financeView);
  const ids = await scopeBranchIds(actor);
  const filter = ids ? { branch: { $in: ids } } : {};
  const [branches, collections] = await Promise.all([
    listAccessibleBranches(actor),
    CashCollection.find(filter).populate("customer", "name customerCode").populate("shipment", "awbNumber").select("collectionNumber branch customer shipment amount status").sort({ createdAt: -1 }).limit(300).lean(),
  ]);
  return serialize({ branches: branches.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code })), collections: collections.map((collection) => ({
    _id: String(collection._id), collectionNumber: collection.collectionNumber, branch: String(collection.branch), amount: collection.amount, status: collection.status,
    customer: collection.customer ? { name: String((collection.customer as unknown as Record<string, unknown>).name ?? ""), customerCode: String((collection.customer as unknown as Record<string, unknown>).customerCode ?? "") } : null,
    awbNumber: collection.shipment ? String((collection.shipment as unknown as Record<string, unknown>).awbNumber ?? "") : "",
  })) });
}

export async function routeOptions(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.networkView);
  const ids = await scopeBranchIds(actor);
  const [branches, vehicles, routes] = await Promise.all([
    listAccessibleBranches(actor),
    Vehicle.find(ids ? { branch: { $in: ids }, active: true, archivedAt: { $exists: false } } : { active: true, archivedAt: { $exists: false } }).select("registrationNumber type branch").sort({ registrationNumber: 1 }).limit(300).lean(),
    Route.find({ active: true, archivedAt: { $exists: false }, ...anyBranchScope(ids, ["origin"]) }).populate("origin destination", "code name").select("code origin destination").sort({ code: 1 }).limit(300).lean(),
  ]);
  return serialize({ branches: branches.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, region: String((branch.region as unknown as { _id?: unknown })?._id ?? branch.region) })), vehicles, routes });
}
