import { Types } from "mongoose";
import { Branch, CreditAccount, Customer, User } from "@/models/core";
import { Manifest, ManifestItem, Shipment } from "@/models/operations";
import { DeliveryRun, DeliveryRunItem, FailedDeliveryAttempt, ReturnToOriginRecord } from "@/models/delivery";
import { AdminAuditLog, ExceptionCase } from "@/models/admin";
import { CashCollection, Invoice } from "@/models/finance";
import type { ActorContext } from "@/types/domain";
import type { reportQuerySchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ForbiddenError, NotFoundError } from "@/lib/domain/errors";
import { canAccessOperationalRegion, emptyScopeFilter, scopeBranchIds } from "@/lib/domain/queries";

export type ReportRow = Record<string, any>;
export interface ReportResult { report: string; columns: string[]; rows: ReportRow[]; generatedAt: string; total?: number; page?: number; pages?: number; }
type ReportInput = z.infer<typeof reportQuerySchema>;

function dateRange(input: ReportInput, field = "bookingDate") {
  if (!input.from && !input.to) return {};
  return { [field]: { ...(input.from ? { $gte: new Date(`${input.from}T00:00:00+05:30`) } : {}), ...(input.to ? { $lte: new Date(`${input.to}T23:59:59+05:30`) } : {}) } };
}

async function shipmentMatch(actor: ActorContext, input: ReportInput, ids: string[] | null) {
  const conditions: Record<string, unknown>[] = [];
  if (ids) {
    if (!ids.length) conditions.push(emptyScopeFilter());
    else {
      const branchIds = ids.map((id) => new Types.ObjectId(id));
      conditions.push({ $or: [{ originBranch: { $in: branchIds } }, { currentBranch: { $in: branchIds } }, { destinationBranch: { $in: branchIds } }] });
    }
  }
  if (input.branchId) {
    const branch = await Branch.findById(input.branchId).lean();
    if (!branch) throw new NotFoundError("Branch");
    assertBranchAccess(actor, branch);
    conditions.push({ currentBranch: new Types.ObjectId(input.branchId) });
  }
  if (input.customerId) {
    const customer = await Customer.findById(input.customerId).lean();
    if (!customer) throw new NotFoundError("Customer");
    const branch = await Branch.findById(customer.homeBranch).lean();
    if (!branch) throw new NotFoundError("Customer home branch");
    assertBranchAccess(actor, branch);
    conditions.push({ "customerAccountSnapshot.customerId": input.customerId });
  }
  if (input.city) conditions.push({ "receiverSnapshot.city": new RegExp(`^${input.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
  if (input.state) conditions.push({ "receiverSnapshot.state": new RegExp(`^${input.state.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
  if (input.serviceType) conditions.push({ serviceType: input.serviceType });
  if (input.routeId) {
    const manifests = await Manifest.find({ route: input.routeId }).distinct("_id");
    const shipmentIds = await ManifestItem.find({ manifest: { $in: manifests }, shipment: { $exists: true } }).distinct("shipment");
    conditions.push({ _id: { $in: shipmentIds } });
  }
  conditions.push(dateRange(input));
  return conditions.length ? { $and: conditions } : {};
}

async function branchMap(ids: unknown[]) {
  const branches = await Branch.find({ _id: { $in: ids.filter(Boolean) } }).select("name code city state region").lean();
  return new Map(branches.map((branch) => [String(branch._id), branch]));
}

function result(report: string, rows: ReportRow[], columns?: string[], pagination?: { total: number; page: number; pages: number }): ReportResult {
  return { report, rows, columns: columns ?? (rows[0] ? Object.keys(rows[0]) : ["message"]), generatedAt: new Date().toISOString(), ...pagination };
}
const reportSkip = (input: ReportInput) => input.format === "csv" ? 0 : (input.page - 1) * input.limit;
const reportLimit = (input: ReportInput) => input.format === "csv" ? 5000 : input.limit;
const pageMeta = (input: ReportInput, total: number) => ({ total, page: input.format === "csv" ? 1 : input.page, pages: Math.ceil(total / reportLimit(input)) });

export async function runReport(input: ReportInput, actor: ActorContext): Promise<ReportResult> {
  assertPermission(actor, PERMISSIONS.reportsView);
  if (["credit-outstanding", "revenue", "price-overrides", "invoice-status"].includes(input.report)) assertPermission(actor, PERMISSIONS.reportsFinancial);
  const canViewFinancials = hasPermission(actor, PERMISSIONS.reportsFinancial);
  if (input.report === "audit") assertPermission(actor, PERMISSIONS.auditView);
  const ids = await scopeBranchIds(actor);
  const match = await shipmentMatch(actor, input, ids);
  switch (input.report) {
    case "shipment-volume": {
      const projection = `awbNumber bookingDate currentStatus originBranch destinationBranch currentBranch customerAccountSnapshot.customerCode receiverSnapshot.city receiverSnapshot.state serviceType chargeableWeight ${canViewFinancials ? "pricingSnapshot.total paymentSnapshot.codAmount" : ""}`;
      const [shipments, total] = await Promise.all([
        Shipment.find(match).select(projection).sort({ bookingDate: -1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        Shipment.countDocuments(match),
      ]);
      const branches = await branchMap(shipments.flatMap((shipment) => [shipment.originBranch, shipment.destinationBranch, shipment.currentBranch]));
      const rows = shipments.map((shipment) => ({ awb: shipment.awbNumber, bookingDate: shipment.bookingDate, status: shipment.currentStatus,
        origin: branches.get(String(shipment.originBranch))?.code, destination: branches.get(String(shipment.destinationBranch))?.code,
        currentBranch: branches.get(String(shipment.currentBranch))?.code, customer: shipment.customerAccountSnapshot?.customerCode ?? "Walk-in",
        receiverCity: shipment.receiverSnapshot.city, receiverState: shipment.receiverSnapshot.state, serviceType: shipment.serviceType,
        chargeableWeight: shipment.chargeableWeight,
        ...(canViewFinancials ? { amount: Number(shipment.pricingSnapshot.total ?? 0), codAmount: Number(shipment.paymentSnapshot.codAmount ?? 0) } : {}) }));
      return result(input.report, rows, undefined, pageMeta(input, total));
    }
    case "ageing": {
      const filter = { $and: [match, { currentStatus: { $nin: ["delivered", "returned_to_sender", "cancelled"] } }] };
      const [shipments, total] = await Promise.all([
        Shipment.find(filter).select("awbNumber currentStatus currentBranch bookingDate expectedDeliveryDate exceptionState").sort({ bookingDate: 1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        Shipment.countDocuments(filter),
      ]);
      const branches = await branchMap(shipments.map((shipment) => shipment.currentBranch));
      const now = Date.now();
      return result(input.report, shipments.map((shipment) => ({ awb: shipment.awbNumber, status: shipment.currentStatus, branch: branches.get(String(shipment.currentBranch))?.code,
        bookingDate: shipment.bookingDate, expectedDeliveryDate: shipment.expectedDeliveryDate, ageDays: Math.floor((now - shipment.bookingDate.getTime()) / 86400000),
        overdueDays: shipment.expectedDeliveryDate ? Math.max(0, Math.floor((now - shipment.expectedDeliveryDate.getTime()) / 86400000)) : 0, exceptionState: shipment.exceptionState })), undefined, pageMeta(input, total));
    }
    case "delivery-performance": {
      const [grouped] = await Shipment.aggregate([
        { $match: match },
        { $group: { _id: "$currentBranch", total: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ["$currentStatus", "delivered"] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ["$currentStatus", "delivery_attempt_failed"] }, 1, 0] } },
          outForDelivery: { $sum: { $cond: [{ $eq: ["$currentStatus", "out_for_delivery"] }, 1, 0] } },
          otherActive: { $sum: { $cond: [{ $in: ["$currentStatus", ["delivered", "delivery_attempt_failed", "out_for_delivery", "cancelled", "returned_to_sender"]] }, 0, 1] } },
        } },
        { $sort: { _id: 1 } },
        { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }], total: [{ $count: "count" }] } },
      ]);
      const groups = (grouped?.rows ?? []) as ReportRow[];
      const branches = await branchMap(groups.map((row) => row._id));
      const rows = groups.map((row) => ({ branchId: String(row._id), branch: branches.get(String(row._id))?.code, total: row.total, delivered: row.delivered,
        failed: row.failed, outForDelivery: row.outForDelivery, otherActive: row.otherActive,
        successRate: row.delivered + row.failed ? Math.round(row.delivered * 10000 / (row.delivered + row.failed)) / 100 : 0 }));
      return result(input.report, rows, ["branch", "total", "delivered", "failed", "outForDelivery", "otherActive", "successRate"], pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "failed-reasons": {
      const filter: Record<string, unknown> = { ...dateRange(input, "attemptedAt") };
      if (ids) filter.location = { $in: ids.map((id) => new Types.ObjectId(id)) };
      if (input.branchId) filter.location = new Types.ObjectId(input.branchId);
      const [grouped] = await FailedDeliveryAttempt.aggregate([
        { $match: filter }, { $group: { _id: { reason: "$reason", outcome: "$outcome" }, attempts: { $sum: 1 } } }, { $sort: { attempts: -1 } },
        { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }], total: [{ $count: "count" }] } },
      ]);
      const rows = ((grouped?.rows ?? []) as ReportRow[]).map((row) => ({ reason: row._id.reason, outcome: row._id.outcome, attempts: row.attempts }));
      return result(input.report, rows, ["reason", "outcome", "attempts"], pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "returns": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ fromBranch: { $in: ids } }, { toBranch: { $in: ids } }];
      if (input.branchId) filter.$or = [{ fromBranch: input.branchId }, { toBranch: input.branchId }];
      const [records, total] = await Promise.all([
        ReturnToOriginRecord.find(filter).select("returnNumber shipment status fromBranch toBranch reason customerApprovalRequired createdAt").sort({ createdAt: -1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        ReturnToOriginRecord.countDocuments(filter),
      ]);
      const shipments = await Shipment.find({ _id: { $in: records.map((record) => record.shipment) } }).select("awbNumber").lean();
      const awbs = new Map(shipments.map((shipment) => [String(shipment._id), shipment.awbNumber]));
      const branches = await branchMap(records.flatMap((record) => [record.fromBranch, record.toBranch]));
      return result(input.report, records.map((record) => ({ returnNumber: record.returnNumber, awb: awbs.get(String(record.shipment)), status: record.status,
        from: branches.get(String(record.fromBranch))?.code, to: branches.get(String(record.toBranch))?.code, reason: record.reason, customerApprovalRequired: record.customerApprovalRequired, createdAt: record.createdAt })), undefined, pageMeta(input, total));
    }
    case "throughput": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ origin: { $in: ids } }, { destination: { $in: ids } }];
      if (input.branchId) filter.$or = [{ origin: input.branchId }, { destination: input.branchId }];
      const [manifests, total] = await Promise.all([
        Manifest.find(filter).select("manifestNumber origin destination status expectedParcelCount actualScannedParcelCount discrepancies.type dispatchTime receiptTime").sort({ createdAt: -1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        Manifest.countDocuments(filter),
      ]);
      const branches = await branchMap(manifests.flatMap((manifest) => [manifest.origin, manifest.destination]));
      return result(input.report, manifests.map((manifest) => ({ manifestNumber: manifest.manifestNumber, origin: branches.get(String(manifest.origin))?.code,
        destination: branches.get(String(manifest.destination))?.code, status: manifest.status, expectedParcels: manifest.expectedParcelCount,
        scannedParcels: manifest.actualScannedParcelCount, discrepancies: manifest.discrepancies.length, dispatchTime: manifest.dispatchTime, receiptTime: manifest.receiptTime })), undefined, pageMeta(input, total));
    }
    case "rider-performance": {
      const runFilter: Record<string, unknown> = { ...dateRange(input, "date") };
      if (ids) runFilter.branch = { $in: ids.map((id) => new Types.ObjectId(id)) };
      if (input.branchId) runFilter.branch = new Types.ObjectId(input.branchId);
      if (input.riderId) runFilter.rider = new Types.ObjectId(input.riderId);
      const [grouped] = await DeliveryRun.aggregate([
        { $match: runFilter },
        { $lookup: { from: DeliveryRunItem.collection.name, localField: "_id", foreignField: "run", as: "items" } },
        { $unwind: "$items" },
        { $group: { _id: { rider: "$rider", branch: "$branch" }, assigned: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ["$items.status", "delivered"] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ["$items.status", "failed"] }, 1, 0] } },
          returned: { $sum: { $cond: [{ $eq: ["$items.status", "returned"] }, 1, 0] } },
        } },
        { $sort: { "_id.rider": 1 } },
        { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }], total: [{ $count: "count" }] } },
      ]);
      const groups = (grouped?.rows ?? []) as ReportRow[];
      const users = await User.find({ _id: { $in: groups.map((row) => row._id.rider) } }).select("name").lean();
      const names = new Map(users.map((user) => [String(user._id), user.name]));
      const branches = await branchMap(groups.map((row) => row._id.branch));
      const rows = groups.map((row) => ({ riderId: String(row._id.rider), rider: names.get(String(row._id.rider)), branchId: String(row._id.branch), branch: branches.get(String(row._id.branch))?.code,
        assigned: row.assigned, delivered: row.delivered, failed: row.failed, returned: row.returned, deliveryRate: row.assigned ? Math.round(row.delivered * 10000 / row.assigned) / 100 : 0 }));
      return result(input.report, rows, undefined, pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "manifest-discrepancies": {
      const filter: Record<string, unknown> = { "discrepancies.0": { $exists: true }, ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ origin: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { destination: { $in: ids.map((id) => new Types.ObjectId(id)) } }];
      if (input.branchId) filter.$or = [{ origin: new Types.ObjectId(input.branchId) }, { destination: new Types.ObjectId(input.branchId) }];
      const [grouped] = await Manifest.aggregate([
        { $match: filter }, { $unwind: "$discrepancies" }, { $sort: { createdAt: -1 } },
        { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }, { $project: { manifestNumber: 1, origin: 1, destination: 1, discrepancy: "$discrepancies" } }], total: [{ $count: "count" }] } },
      ]);
      const records = (grouped?.rows ?? []) as ReportRow[];
      const branches = await branchMap(records.flatMap((record) => [record.origin, record.destination]));
      const rows = records.map((record) => ({ manifestNumber: record.manifestNumber, origin: branches.get(String(record.origin))?.code, destination: branches.get(String(record.destination))?.code,
        type: record.discrepancy.type, awb: record.discrepancy.awbNumber, notes: record.discrepancy.notes, resolved: record.discrepancy.resolved, createdAt: record.discrepancy.createdAt }));
      return result(input.report, rows, undefined, pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "credit-outstanding": {
      const customerFilter: Record<string, unknown> = { archivedAt: { $exists: false } };
      if (ids) customerFilter.homeBranch = { $in: ids };
      if (input.branchId) customerFilter.homeBranch = input.branchId;
      if (input.customerId) customerFilter._id = input.customerId;
      const [customers, total] = await Promise.all([
        Customer.find(customerFilter).select("customerCode name homeBranch type").sort({ name: 1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        Customer.countDocuments(customerFilter),
      ]);
      const accounts = await CreditAccount.find({ customer: { $in: customers.map((customer) => customer._id) } }).select("customer status creditLimit outstandingBalance codLimit codOutstanding").lean();
      const accountMap = new Map(accounts.map((account) => [String(account.customer), account]));
      const branches = await branchMap(customers.map((customer) => customer.homeBranch));
      return result(input.report, customers.map((customer) => {
        const account = accountMap.get(String(customer._id));
        return { customerCode: customer.customerCode, customer: customer.name, branch: branches.get(String(customer.homeBranch))?.code, type: customer.type,
          status: account?.status, creditLimit: account?.creditLimit ?? 0, outstandingBalance: account?.outstandingBalance ?? 0,
          codLimit: account?.codLimit ?? 0, codOutstanding: account?.codOutstanding ?? 0 };
      }), undefined, pageMeta(input, total));
    }
    case "revenue": {
      const [grouped] = await Shipment.aggregate([
        { $match: match }, { $group: { _id: { $dateToString: { date: "$bookingDate", format: "%Y-%m-%d", timezone: "Asia/Kolkata" } },
          bookings: { $sum: 1 }, revenue: { $sum: { $toDouble: "$pricingSnapshot.total" } }, cod: { $sum: { $toDouble: "$paymentSnapshot.codAmount" } },
          overrides: { $sum: { $cond: [{ $ifNull: ["$pricingSnapshot.override", false] }, 1, 0] } } } },
        { $sort: { _id: -1 } }, { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }], total: [{ $count: "count" }] } },
      ]);
      const rows = ((grouped?.rows ?? []) as ReportRow[]).map((row) => ({ date: row._id, bookings: row.bookings, revenue: row.revenue, cod: row.cod, overrides: row.overrides }));
      return result(input.report, rows, ["date", "bookings", "revenue", "cod", "overrides"], pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "price-overrides": {
      const filter = { $and: [match, { "pricingSnapshot.override": { $exists: true, $ne: null } }] };
      const [shipments, total] = await Promise.all([
        Shipment.find(filter).select("awbNumber bookingDate originBranch bookedBy pricingSnapshot.calculatedTotal pricingSnapshot.override").sort({ bookingDate: -1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        Shipment.countDocuments(filter),
      ]);
      const users = await User.find({ _id: { $in: shipments.map((shipment) => shipment.bookedBy) } }).select("name").lean();
      const names = new Map(users.map((user) => [String(user._id), user.name]));
      const branches = await branchMap(shipments.map((shipment) => shipment.originBranch));
      return result(input.report, shipments.map((shipment) => ({ awb: shipment.awbNumber, bookingDate: shipment.bookingDate, branch: branches.get(String(shipment.originBranch))?.code,
        bookedBy: names.get(String(shipment.bookedBy)), calculatedTotal: shipment.pricingSnapshot.calculatedTotal,
        overrideAmount: (shipment.pricingSnapshot.override as { amount?: number } | null)?.amount, reason: (shipment.pricingSnapshot.override as { reason?: string } | null)?.reason })), undefined, pageMeta(input, total));
    }
    case "invoice-status": {
      const invoiceMatch: Record<string, unknown> = { ...dateRange(input, "issueDate") };
      if (input.customerId) invoiceMatch.customer = new Types.ObjectId(input.customerId);
      const scope: Record<string, unknown> = {};
      if (ids) scope["customer.homeBranch"] = { $in: ids.map((id) => new Types.ObjectId(id)) };
      if (input.branchId) scope["customer.homeBranch"] = new Types.ObjectId(input.branchId);
      const [grouped] = await Invoice.aggregate([
        { $match: invoiceMatch },
        { $lookup: { from: Customer.collection.name, localField: "customer", foreignField: "_id", as: "customer" } },
        { $unwind: "$customer" }, ...(Object.keys(scope).length ? [{ $match: scope }] : []),
        { $sort: { issueDate: -1 } },
        { $facet: { rows: [{ $skip: reportSkip(input) }, { $limit: reportLimit(input) }, { $project: { _id: 0, invoiceNumber: 1, customerCode: "$customer.customerCode", status: 1, issueDate: 1, dueDate: 1, total: 1, amountPaid: 1, balance: 1 } }], total: [{ $count: "count" }] } },
      ]);
      return result(input.report, (grouped?.rows ?? []) as ReportRow[], ["invoiceNumber", "customerCode", "status", "issueDate", "dueDate", "total", "amountPaid", "balance"], pageMeta(input, Number(grouped?.total?.[0]?.count ?? 0)));
    }
    case "audit": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) {
        const clauses: Record<string, unknown>[] = ids.length ? [{ branch: { $in: ids } }] : [];
        for (const regionId of actor.regionIds) {
          if (!await canAccessOperationalRegion(actor, regionId)) continue;
          // Region-only audit events remain visible only when that region is in
          // operational scope. Never use a broad region clause to bypass an
          // active branch; branch-associated events already use the ID clause.
          clauses.push({ branch: { $in: [null] }, region: regionId });
        }
        if (clauses.length) filter.$or = clauses;
        else Object.assign(filter, emptyScopeFilter());
      }
      const [logs, total] = await Promise.all([
        AdminAuditLog.find(filter).select("createdAt actor action entityType entityId branch reason oldValue newValue correlationId").sort({ createdAt: -1 }).skip(reportSkip(input)).limit(reportLimit(input)).lean(),
        AdminAuditLog.countDocuments(filter),
      ]);
      const branches = await branchMap(logs.map((log) => log.branch));
      return result(input.report, logs.map((log) => ({ timestamp: log.createdAt, actor: log.actor.name, role: log.actor.role, action: log.action,
        entityType: log.entityType, entityId: log.entityId, branch: branches.get(String(log.branch))?.code, reason: log.reason,
        oldValue: log.oldValue ? JSON.stringify(log.oldValue) : "", newValue: log.newValue ? JSON.stringify(log.newValue) : "", correlationId: log.correlationId })), undefined, pageMeta(input, total));
    }
  }
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export function reportToCsv(report: ReportResult): string {
  return `\uFEFF${report.columns.map(csvCell).join(",")}\r\n${report.rows.map((row) => report.columns.map((column) => csvCell(row[column])).join(",")).join("\r\n")}`;
}

export async function dashboardData(actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.dashboard);
  if (actor.role === "delivery_rider") return riderDashboard(actor);
  const ids = await scopeBranchIds(actor);
  const aggregateBranchIds = ids?.map((id) => new Types.ObjectId(id));
  const base: Record<string, unknown> = ids ? (ids.length ? { $or: [{ originBranch: { $in: aggregateBranchIds } }, { currentBranch: { $in: aggregateBranchIds } }, { destinationBranch: { $in: aggregateBranchIds } }] } : emptyScopeFilter()) : {};
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today.getTime() + 86400000);
  const active = { $nin: ["delivered", "returned_to_sender", "cancelled"] };
  const count = (extra: Record<string, unknown>) => Shipment.countDocuments({ $and: [base, extra] });
  const [totalActive, todayBookings, inTransit, outForDelivery, deliveredToday, failed, held, returns, overdue] = await Promise.all([
    count({ currentStatus: active }), count({ bookingDate: { $gte: today, $lt: tomorrow } }), count({ currentStatus: { $in: ["dispatched", "return_in_transit"] } }),
    count({ currentStatus: "out_for_delivery" }), count({ currentStatus: "delivered", updatedAt: { $gte: today, $lt: tomorrow } }),
    count({ currentStatus: "delivery_attempt_failed" }), count({ currentStatus: "held_at_branch" }), count({ currentStatus: { $in: ["return_initiated", "return_in_transit"] } }),
    count({ currentStatus: active, expectedDeliveryDate: { $lt: new Date() } }),
  ]);
  const exceptionFilter: Record<string, unknown> = { status: { $in: ["open", "in_progress"] } };
  if (ids) exceptionFilter.branch = { $in: ids };
  const openExceptions = await ExceptionCase.countDocuments(exceptionFilter);
  const discrepancyFilter: Record<string, unknown> = { "discrepancies.0": { $exists: true }, status: { $in: ["received", "reconciled"] } };
  if (ids) discrepancyFilter.$or = [{ origin: { $in: ids } }, { destination: { $in: ids } }];
  const manifestDiscrepancies = await Manifest.countDocuments(discrepancyFilter);
  const canViewFinancials = hasPermission(actor, PERMISSIONS.reportsFinancial);
  const canViewAudit = hasPermission(actor, PERMISSIONS.auditView);
  const balances = canViewFinancials ? await CreditAccount.aggregate([
    ...(ids ? [
      { $lookup: { from: Customer.collection.name, localField: "customer", foreignField: "_id", as: "customer" } },
      { $unwind: "$customer" },
      { $match: { "customer.homeBranch": { $in: aggregateBranchIds } } },
    ] : []),
    { $group: { _id: null, credit: { $sum: "$outstandingBalance" }, cod: { $sum: "$codOutstanding" } } },
  ]) : [];
  const revenue = canViewFinancials ? await Shipment.aggregate([{ $match: { $and: [base, { bookingDate: { $gte: today, $lt: tomorrow } }] } }, { $group: { _id: null, total: { $sum: { $toDouble: "$pricingSnapshot.total" } }, bookings: { $sum: 1 } } }]) : [];
  const performance = await Shipment.aggregate([{ $match: base }, { $group: { _id: "$currentBranch", active: { $sum: { $cond: [{ $in: ["$currentStatus", ["delivered", "returned_to_sender", "cancelled"]] }, 0, 1] } }, delivered: { $sum: { $cond: [{ $eq: ["$currentStatus", "delivered"] }, 1, 0] } } } }, { $sort: { active: -1 } }, { $limit: 10 }]);
  const branches = await branchMap(performance.map((row) => row._id));
  const auditFilter: Record<string, unknown> = ids ? { branch: { $in: ids } } : {};
  const recentActivity = canViewAudit ? await AdminAuditLog.find(auditFilter).select("createdAt actor action entityType entityId branch").sort({ createdAt: -1 }).limit(12).lean() : [];
  const branchFocused = Boolean(actor.activeBranchId) || (ids !== null && !["regional_manager", "super_admin", "national_operations"].includes(actor.role));
  const branchQueues = branchFocused && ids ? {
    awaitingInward: await Shipment.countDocuments({ currentBranch: { $in: ids }, currentStatus: "received_at_origin_branch" }),
    awaitingProcessing: await Shipment.countDocuments({ currentBranch: { $in: ids }, currentStatus: { $in: ["inward_received", "sorted", "bagged"] } }),
    incomingManifests: await Manifest.countDocuments({ destination: { $in: ids }, status: "dispatched" }),
    outgoingManifests: await Manifest.countDocuments({ origin: { $in: ids }, status: { $in: ["draft", "sealed"] } }),
    deliveryRuns: await DeliveryRun.countDocuments({ branch: { $in: ids }, status: { $in: ["assigned", "handed_over", "in_progress", "completed"] } }),
    cashTasks: await CashCollection.countDocuments({ branch: { $in: ids }, status: "expected" }),
  } : null;
  return { scope: (branchFocused ? "branch" : "national") as "branch" | "national", canViewFinancials, canViewAudit, metrics: { totalActive, todayBookings, inTransit, outForDelivery, deliveredToday, failed, held, returns, overdue, openExceptions, manifestDiscrepancies,
    creditOutstanding: balances[0]?.credit ?? 0, codOutstanding: balances[0]?.cod ?? 0, revenueToday: revenue[0]?.total ?? 0 }, branchQueues,
    performance: performance.map((row) => ({ branch: branches.get(String(row._id))?.name ?? "Unknown", code: branches.get(String(row._id))?.code, active: row.active, delivered: row.delivered })), recentActivity };
}

export async function riderDashboard(actor: ActorContext) {
  if (actor.role !== "delivery_rider") throw new ForbiddenError("Rider dashboard only");
  const runs = await DeliveryRun.find({ rider: actor.userId }).sort({ date: -1, createdAt: -1 }).limit(30).lean();
  const items = await DeliveryRunItem.find({ run: { $in: runs.map((run) => run._id) } }).select("run shipment status").lean();
  const shipments = await Shipment.find({ _id: { $in: items.map((item) => item.shipment) } }).select("awbNumber currentStatus receiverSnapshot parcelDetails.category parcelDetails.packages parcelDetails.specialInstructions paymentSnapshot.paymentType paymentSnapshot.codAmount paymentSnapshot.amountDue deliveryAttemptCount").lean();
  const shipmentMap = new Map(shipments.map((shipment) => [String(shipment._id), shipment]));
  const runRows = runs.map((run) => {
    const runItems = items.filter((item) => String(item.run) === String(run._id));
    return { run, items: runItems.map((item) => {
      const shipment = shipmentMap.get(String(item.shipment));
      return { item, shipment: shipment ? { _id: shipment._id, awbNumber: shipment.awbNumber, currentStatus: shipment.currentStatus,
        receiverSnapshot: shipment.receiverSnapshot, parcelDetails: { category: shipment.parcelDetails.category, packages: shipment.parcelDetails.packages, specialInstructions: shipment.parcelDetails.specialInstructions },
        paymentSnapshot: { paymentType: shipment.paymentSnapshot.paymentType, codAmount: shipment.paymentSnapshot.codAmount, amountDue: shipment.paymentSnapshot.amountDue }, deliveryAttemptCount: shipment.deliveryAttemptCount } : null };
    }) };
  });
  const activeItems = items.filter((item) => !["delivered", "returned", "cancelled"].includes(item.status));
  return { scope: "rider" as const, runs: runRows, metrics: { assignedRuns: runs.length, pending: activeItems.length,
    delivered: items.filter((item) => item.status === "delivered").length, failed: items.filter((item) => item.status === "failed").length,
    returned: items.filter((item) => item.status === "returned").length } };
}
