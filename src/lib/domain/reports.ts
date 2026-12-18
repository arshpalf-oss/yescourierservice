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

export type ReportRow = Record<string, any>;
export interface ReportResult { report: string; columns: string[]; rows: ReportRow[]; generatedAt: string; }
type ReportInput = z.infer<typeof reportQuerySchema>;

async function scopeBranchIds(actor: ActorContext): Promise<string[] | null> {
  if (["super_admin", "national_operations"].includes(actor.role)) return null;
  const ids = new Set(actor.branchIds);
  if (actor.role === "regional_manager" && actor.regionIds.length) {
    const branches = await Branch.find({ region: { $in: actor.regionIds } }).distinct("_id");
    branches.forEach((id) => ids.add(String(id)));
  }
  return [...ids];
}

function dateRange(input: ReportInput, field = "bookingDate") {
  if (!input.from && !input.to) return {};
  return { [field]: { ...(input.from ? { $gte: new Date(`${input.from}T00:00:00+05:30`) } : {}), ...(input.to ? { $lte: new Date(`${input.to}T23:59:59+05:30`) } : {}) } };
}

async function shipmentMatch(actor: ActorContext, input: ReportInput) {
  const conditions: Record<string, unknown>[] = [];
  const ids = await scopeBranchIds(actor);
  if (ids) {
    if (!ids.length) conditions.push({ _id: null });
    else conditions.push({ $or: [{ originBranch: { $in: ids } }, { currentBranch: { $in: ids } }, { destinationBranch: { $in: ids } }] });
  }
  if (input.branchId) {
    const branch = await Branch.findById(input.branchId).lean();
    if (!branch) throw new NotFoundError("Branch");
    assertBranchAccess(actor, branch);
    conditions.push({ currentBranch: input.branchId });
  }
  if (input.customerId) {
    const customer = await Customer.findById(input.customerId).lean();
    if (!customer) throw new NotFoundError("Customer");
    const branch = await Branch.findById(customer.homeBranch).lean();
    if (branch) assertBranchAccess(actor, branch);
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

function result(report: string, rows: ReportRow[], columns?: string[]): ReportResult {
  return { report, rows, columns: columns ?? (rows[0] ? Object.keys(rows[0]) : ["message"]), generatedAt: new Date().toISOString() };
}

export async function runReport(input: ReportInput, actor: ActorContext): Promise<ReportResult> {
  assertPermission(actor, PERMISSIONS.reportsView);
  if (["credit-outstanding", "revenue", "price-overrides", "invoice-status"].includes(input.report)) assertPermission(actor, PERMISSIONS.reportsFinancial);
  const canViewFinancials = hasPermission(actor, PERMISSIONS.reportsFinancial);
  if (input.report === "audit") assertPermission(actor, PERMISSIONS.auditView);
  const match = await shipmentMatch(actor, input);
  const ids = await scopeBranchIds(actor);
  switch (input.report) {
    case "shipment-volume": {
      const shipments = await Shipment.find(match).sort({ bookingDate: -1 }).limit(5000).lean();
      const branches = await branchMap(shipments.flatMap((shipment) => [shipment.originBranch, shipment.destinationBranch, shipment.currentBranch]));
      const rows = shipments.map((shipment) => ({ awb: shipment.awbNumber, bookingDate: shipment.bookingDate, status: shipment.currentStatus,
        origin: branches.get(String(shipment.originBranch))?.code, destination: branches.get(String(shipment.destinationBranch))?.code,
        currentBranch: branches.get(String(shipment.currentBranch))?.code, customer: shipment.customerAccountSnapshot?.customerCode ?? "Walk-in",
        receiverCity: shipment.receiverSnapshot.city, receiverState: shipment.receiverSnapshot.state, serviceType: shipment.serviceType,
        chargeableWeight: shipment.chargeableWeight,
        ...(canViewFinancials ? { amount: Number(shipment.pricingSnapshot.total ?? 0), codAmount: Number(shipment.paymentSnapshot.codAmount ?? 0) } : {}) }));
      return result(input.report, rows);
    }
    case "ageing": {
      const shipments = await Shipment.find({ $and: [match, { currentStatus: { $nin: ["delivered", "returned_to_sender", "cancelled"] } }] }).sort({ bookingDate: 1 }).limit(5000).lean();
      const branches = await branchMap(shipments.map((shipment) => shipment.currentBranch));
      const now = Date.now();
      return result(input.report, shipments.map((shipment) => ({ awb: shipment.awbNumber, status: shipment.currentStatus, branch: branches.get(String(shipment.currentBranch))?.code,
        bookingDate: shipment.bookingDate, expectedDeliveryDate: shipment.expectedDeliveryDate, ageDays: Math.floor((now - shipment.bookingDate.getTime()) / 86400000),
        overdueDays: shipment.expectedDeliveryDate ? Math.max(0, Math.floor((now - shipment.expectedDeliveryDate.getTime()) / 86400000)) : 0, exceptionState: shipment.exceptionState })));
    }
    case "delivery-performance": {
      const shipments = await Shipment.find(match).lean();
      const groups = new Map<string, ReportRow>();
      for (const shipment of shipments) {
        const key = String(shipment.currentBranch);
        const row = groups.get(key) ?? { branchId: key, total: 0, delivered: 0, failed: 0, outForDelivery: 0, otherActive: 0 };
        row.total += 1;
        if (shipment.currentStatus === "delivered") row.delivered += 1;
        else if (shipment.currentStatus === "delivery_attempt_failed") row.failed += 1;
        else if (shipment.currentStatus === "out_for_delivery") row.outForDelivery += 1;
        else if (!["cancelled", "returned_to_sender"].includes(shipment.currentStatus)) row.otherActive += 1;
        groups.set(key, row);
      }
      const branches = await branchMap([...groups.keys()]);
      const rows = [...groups.values()].map((row) => ({ ...row, branch: branches.get(row.branchId)?.code, successRate: row.delivered + row.failed ? Math.round(row.delivered * 10000 / (row.delivered + row.failed)) / 100 : 0 }));
      return result(input.report, rows, ["branch", "total", "delivered", "failed", "outForDelivery", "otherActive", "successRate"]);
    }
    case "failed-reasons": {
      const filter: Record<string, unknown> = { ...dateRange(input, "attemptedAt") };
      if (ids) filter.location = { $in: ids };
      if (input.branchId) filter.location = input.branchId;
      const attempts = await FailedDeliveryAttempt.find(filter).limit(5000).lean();
      const groups = new Map<string, ReportRow>();
      attempts.forEach((attempt) => {
        const key = `${attempt.reason}|${attempt.outcome}`;
        const row = groups.get(key) ?? { reason: attempt.reason, outcome: attempt.outcome, attempts: 0 };
        row.attempts += 1; groups.set(key, row);
      });
      return result(input.report, [...groups.values()].sort((a, b) => b.attempts - a.attempts));
    }
    case "returns": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ fromBranch: { $in: ids } }, { toBranch: { $in: ids } }];
      const records = await ReturnToOriginRecord.find(filter).limit(5000).lean();
      const shipments = await Shipment.find({ _id: { $in: records.map((record) => record.shipment) } }).select("awbNumber").lean();
      const awbs = new Map(shipments.map((shipment) => [String(shipment._id), shipment.awbNumber]));
      const branches = await branchMap(records.flatMap((record) => [record.fromBranch, record.toBranch]));
      return result(input.report, records.map((record) => ({ returnNumber: record.returnNumber, awb: awbs.get(String(record.shipment)), status: record.status,
        from: branches.get(String(record.fromBranch))?.code, to: branches.get(String(record.toBranch))?.code, reason: record.reason, customerApprovalRequired: record.customerApprovalRequired, createdAt: record.createdAt })));
    }
    case "throughput": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ origin: { $in: ids } }, { destination: { $in: ids } }];
      const manifests = await Manifest.find(filter).limit(5000).lean();
      const branches = await branchMap(manifests.flatMap((manifest) => [manifest.origin, manifest.destination]));
      return result(input.report, manifests.map((manifest) => ({ manifestNumber: manifest.manifestNumber, origin: branches.get(String(manifest.origin))?.code,
        destination: branches.get(String(manifest.destination))?.code, status: manifest.status, expectedParcels: manifest.expectedParcelCount,
        scannedParcels: manifest.actualScannedParcelCount, discrepancies: manifest.discrepancies.length, dispatchTime: manifest.dispatchTime, receiptTime: manifest.receiptTime })));
    }
    case "rider-performance": {
      const runFilter: Record<string, unknown> = { ...dateRange(input, "date") };
      if (ids) runFilter.branch = { $in: ids };
      if (input.riderId) runFilter.rider = input.riderId;
      const runs = await DeliveryRun.find(runFilter).limit(1000).lean();
      const items = await DeliveryRunItem.find({ run: { $in: runs.map((run) => run._id) } }).lean();
      const runMap = new Map(runs.map((run) => [String(run._id), run]));
      const groups = new Map<string, ReportRow>();
      items.forEach((item) => {
        const run = runMap.get(String(item.run)); if (!run) return;
        const key = String(run.rider);
        const row = groups.get(key) ?? { riderId: key, branchId: String(run.branch), assigned: 0, delivered: 0, failed: 0, returned: 0 };
        row.assigned += 1;
        if (item.status === "delivered") row.delivered += 1;
        if (item.status === "failed") row.failed += 1;
        if (item.status === "returned") row.returned += 1;
        groups.set(key, row);
      });
      const users = await User.find({ _id: { $in: [...groups.keys()] } }).select("name").lean();
      const names = new Map(users.map((user) => [String(user._id), user.name]));
      const branches = await branchMap([...groups.values()].map((row) => row.branchId));
      return result(input.report, [...groups.values()].map((row) => ({ ...row, rider: names.get(row.riderId), branch: branches.get(row.branchId)?.code,
        deliveryRate: row.assigned ? Math.round(row.delivered * 10000 / row.assigned) / 100 : 0 })));
    }
    case "manifest-discrepancies": {
      const filter: Record<string, unknown> = { "discrepancies.0": { $exists: true }, ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ origin: { $in: ids } }, { destination: { $in: ids } }];
      const manifests = await Manifest.find(filter).limit(1000).lean();
      const branches = await branchMap(manifests.flatMap((manifest) => [manifest.origin, manifest.destination]));
      return result(input.report, manifests.flatMap((manifest) => manifest.discrepancies.map((discrepancy) => ({ manifestNumber: manifest.manifestNumber,
        origin: branches.get(String(manifest.origin))?.code, destination: branches.get(String(manifest.destination))?.code,
        type: discrepancy.type, awb: discrepancy.awbNumber, notes: discrepancy.notes, resolved: discrepancy.resolved, createdAt: discrepancy.createdAt }))));
    }
    case "credit-outstanding": {
      const customerFilter: Record<string, unknown> = { archivedAt: { $exists: false } };
      if (ids) customerFilter.homeBranch = { $in: ids };
      if (input.customerId) customerFilter._id = input.customerId;
      const customers = await Customer.find(customerFilter).lean();
      const accounts = await CreditAccount.find({ customer: { $in: customers.map((customer) => customer._id) } }).lean();
      const accountMap = new Map(accounts.map((account) => [String(account.customer), account]));
      const branches = await branchMap(customers.map((customer) => customer.homeBranch));
      return result(input.report, customers.map((customer) => {
        const account = accountMap.get(String(customer._id));
        return { customerCode: customer.customerCode, customer: customer.name, branch: branches.get(String(customer.homeBranch))?.code, type: customer.type,
          status: account?.status, creditLimit: account?.creditLimit ?? 0, outstandingBalance: account?.outstandingBalance ?? 0,
          codLimit: account?.codLimit ?? 0, codOutstanding: account?.codOutstanding ?? 0 };
      }));
    }
    case "revenue": {
      const rows = await Shipment.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { date: "$bookingDate", format: "%Y-%m-%d", timezone: "Asia/Kolkata" } },
        bookings: { $sum: 1 }, revenue: { $sum: { $toDouble: "$pricingSnapshot.total" } }, cod: { $sum: { $toDouble: "$paymentSnapshot.codAmount" } },
        overrides: { $sum: { $cond: [{ $ifNull: ["$pricingSnapshot.override", false] }, 1, 0] } } } }, { $sort: { _id: -1 } }, { $limit: 5000 }]);
      return result(input.report, rows.map((row) => ({ date: row._id, bookings: row.bookings, revenue: row.revenue, cod: row.cod, overrides: row.overrides })));
    }
    case "price-overrides": {
      const shipments = await Shipment.find({ $and: [match, { "pricingSnapshot.override": { $exists: true, $ne: null } }] }).limit(5000).lean();
      const users = await User.find({ _id: { $in: shipments.map((shipment) => shipment.bookedBy) } }).select("name").lean();
      const names = new Map(users.map((user) => [String(user._id), user.name]));
      const branches = await branchMap(shipments.map((shipment) => shipment.originBranch));
      return result(input.report, shipments.map((shipment) => ({ awb: shipment.awbNumber, bookingDate: shipment.bookingDate, branch: branches.get(String(shipment.originBranch))?.code,
        bookedBy: names.get(String(shipment.bookedBy)), calculatedTotal: shipment.pricingSnapshot.calculatedTotal,
        overrideAmount: (shipment.pricingSnapshot.override as { amount?: number } | null)?.amount, reason: (shipment.pricingSnapshot.override as { reason?: string } | null)?.reason })));
    }
    case "invoice-status": {
      const customerFilter: Record<string, unknown> = ids ? { homeBranch: { $in: ids } } : {};
      if (input.customerId) customerFilter._id = input.customerId;
      const customers = await Customer.find(customerFilter).lean();
      const filter: Record<string, unknown> = { customer: { $in: customers.map((customer) => customer._id) }, ...dateRange(input, "issueDate") };
      const invoices = await Invoice.find(filter).limit(5000).lean();
      const customerMap = new Map(customers.map((customer) => [String(customer._id), customer]));
      return result(input.report, invoices.map((invoice) => ({ invoiceNumber: invoice.invoiceNumber, customer: customerMap.get(String(invoice.customer))?.customerCode,
        status: invoice.status, issueDate: invoice.issueDate, dueDate: invoice.dueDate, total: invoice.total, amountPaid: invoice.amountPaid, balance: invoice.balance })));
    }
    case "audit": {
      const filter: Record<string, unknown> = { ...dateRange(input, "createdAt") };
      if (ids) filter.$or = [{ branch: { $in: ids } }, ...(actor.regionIds.length ? [{ region: { $in: actor.regionIds } }] : [])];
      const logs = await AdminAuditLog.find(filter).sort({ createdAt: -1 }).limit(5000).lean();
      const branches = await branchMap(logs.map((log) => log.branch));
      return result(input.report, logs.map((log) => ({ timestamp: log.createdAt, actor: log.actor.name, role: log.actor.role, action: log.action,
        entityType: log.entityType, entityId: log.entityId, branch: branches.get(String(log.branch))?.code, reason: log.reason,
        oldValue: log.oldValue ? JSON.stringify(log.oldValue) : "", newValue: log.newValue ? JSON.stringify(log.newValue) : "", correlationId: log.correlationId })));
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
  const base: Record<string, unknown> = ids ? (ids.length ? { $or: [{ originBranch: { $in: ids } }, { currentBranch: { $in: ids } }, { destinationBranch: { $in: ids } }] } : { _id: null }) : {};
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
  const customerFilter: Record<string, unknown> = ids ? { homeBranch: { $in: ids } } : {};
  const customerIds = await Customer.find(customerFilter).distinct("_id");
  const canViewFinancials = hasPermission(actor, PERMISSIONS.reportsFinancial);
  const canViewAudit = hasPermission(actor, PERMISSIONS.auditView);
  const balances = canViewFinancials ? await CreditAccount.aggregate([{ $match: { customer: { $in: customerIds } } }, { $group: { _id: null, credit: { $sum: "$outstandingBalance" }, cod: { $sum: "$codOutstanding" } } }]) : [];
  const revenue = canViewFinancials ? await Shipment.aggregate([{ $match: { $and: [base, { bookingDate: { $gte: today, $lt: tomorrow } }] } }, { $group: { _id: null, total: { $sum: { $toDouble: "$pricingSnapshot.total" } }, bookings: { $sum: 1 } } }]) : [];
  const performance = await Shipment.aggregate([{ $match: base }, { $group: { _id: "$currentBranch", active: { $sum: { $cond: [{ $in: ["$currentStatus", ["delivered", "returned_to_sender", "cancelled"]] }, 0, 1] } }, delivered: { $sum: { $cond: [{ $eq: ["$currentStatus", "delivered"] }, 1, 0] } } } }, { $sort: { active: -1 } }, { $limit: 10 }]);
  const branches = await branchMap(performance.map((row) => row._id));
  const auditFilter: Record<string, unknown> = ids ? { branch: { $in: ids } } : {};
  const recentActivity = canViewAudit ? await AdminAuditLog.find(auditFilter).sort({ createdAt: -1 }).limit(12).lean() : [];
  const branchQueues = ids && actor.role !== "regional_manager" ? {
    awaitingInward: await Shipment.countDocuments({ currentBranch: { $in: ids }, currentStatus: "received_at_origin_branch" }),
    awaitingProcessing: await Shipment.countDocuments({ currentBranch: { $in: ids }, currentStatus: { $in: ["inward_received", "sorted", "bagged"] } }),
    incomingManifests: await Manifest.countDocuments({ destination: { $in: ids }, status: "dispatched" }),
    outgoingManifests: await Manifest.countDocuments({ origin: { $in: ids }, status: { $in: ["draft", "sealed"] } }),
    deliveryRuns: await DeliveryRun.countDocuments({ branch: { $in: ids }, status: { $in: ["assigned", "handed_over", "in_progress", "completed"] } }),
    cashTasks: await CashCollection.countDocuments({ branch: { $in: ids }, status: "expected" }),
  } : null;
  return { scope: (ids && actor.role !== "regional_manager" ? "branch" : "national") as "branch" | "national", canViewFinancials, canViewAudit, metrics: { totalActive, todayBookings, inTransit, outForDelivery, deliveredToday, failed, held, returns, overdue, openExceptions, manifestDiscrepancies,
    creditOutstanding: balances[0]?.credit ?? 0, codOutstanding: balances[0]?.cod ?? 0, revenueToday: revenue[0]?.total ?? 0 }, branchQueues,
    performance: performance.map((row) => ({ branch: branches.get(String(row._id))?.name ?? "Unknown", code: branches.get(String(row._id))?.code, active: row.active, delivered: row.delivered })), recentActivity };
}

export async function riderDashboard(actor: ActorContext) {
  if (actor.role !== "delivery_rider") throw new ForbiddenError("Rider dashboard only");
  const runs = await DeliveryRun.find({ rider: actor.userId }).sort({ date: -1, createdAt: -1 }).limit(30).lean();
  const items = await DeliveryRunItem.find({ run: { $in: runs.map((run) => run._id) } }).lean();
  const shipments = await Shipment.find({ _id: { $in: items.map((item) => item.shipment) } }).lean();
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
