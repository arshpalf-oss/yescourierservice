import { Branch } from "@/models/core";
import { BagOrContainer, Manifest, ManifestItem, Shipment } from "@/models/operations";
import { DeliveryRun, DeliveryRunItem, ReturnToOriginRecord } from "@/models/delivery";
import { ExceptionCase, PickupRequest } from "@/models/admin";
import type { ActorContext } from "@/types/domain";
import type { z } from "zod";
import type { operationListSchema } from "@/lib/validation/schemas";
import { assertPermission, canViewCustomerFinance, PERMISSIONS } from "@/lib/permissions";
import { assertAssignedBranchAccess, assertBranchAccess, canAccessBranch } from "@/lib/auth/scope";
import { ForbiddenError, NotFoundError } from "@/lib/domain/errors";
import { anyBranchScope, authorizedScopeBranchIds, canAccessOperationalRegion, emptyScopeFilter, scopeBranchIds } from "@/lib/domain/queries";
import type {
  BagDetailData, BagListData, BagRecord, BagShipmentRecord, DeliveryRunDetailData, DeliveryRunListData,
  DeliveryRunItemRecord, DeliveryRunRecord, ExceptionListData, ExceptionRecord, LocationLabel, ManifestDetailData,
  ManifestItemRecord, ManifestListData, ManifestRecord, PersonLabel, PickupRequestListData, PickupRequestRecord,
  ReturnListData, ReturnRecord,
} from "@/types/operations-dto";

type ListInput = z.infer<typeof operationListSchema>;
type LooseRecord = Record<string, any>;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pageFilter = (input: ListInput) => ({ skip: (input.page - 1) * input.limit, limit: input.limit });
const pages = (total: number, limit: number) => Math.ceil(total / limit);

function locationLabel(value: unknown): LocationLabel {
  const record = (value ?? {}) as LooseRecord;
  return {
    _id: String(record._id ?? value ?? ""), name: String(record.name ?? ""), code: String(record.code ?? ""),
    city: String(record.city ?? ""), region: record.region ? String(record.region._id ?? record.region) : undefined,
  };
}
const nullableLocation = (value: unknown): LocationLabel | null => value ? locationLabel(value) : null;
function personLabel(value: unknown): PersonLabel | null {
  if (!value) return null;
  const record = value as LooseRecord;
  return { _id: String(record._id ?? value), name: String(record.name ?? ""), ...(record.phone ? { phone: String(record.phone) } : {}) };
}
function shipmentLabel(value: unknown) {
  if (!value) return null;
  const record = value as LooseRecord;
  return { _id: String(record._id ?? value), awbNumber: String(record.awbNumber ?? ""), currentStatus: String(record.currentStatus ?? "") };
}

function bagDto(value: unknown): BagRecord {
  const bag = value as LooseRecord;
  return {
    _id: String(bag._id), code: String(bag.code), barcodeData: String(bag.barcodeData), type: String(bag.type),
    customType: bag.customType ? String(bag.customType) : undefined, status: String(bag.status),
    origin: locationLabel(bag.origin), destination: locationLabel(bag.destination), shipmentIds: (bag.shipmentIds ?? []).map(String),
    shipmentCount: Number(bag.shipmentCount ?? 0),
    activeManifest: bag.activeManifest ? { _id: String(bag.activeManifest._id ?? bag.activeManifest), manifestNumber: String(bag.activeManifest.manifestNumber ?? ""), status: bag.activeManifest.status ? String(bag.activeManifest.status) : undefined } : null,
    createdAt: bag.createdAt, updatedAt: bag.updatedAt, sealedAt: bag.sealedAt, dispatchedAt: bag.dispatchedAt,
    receivedAt: bag.receivedAt, closedAt: bag.closedAt,
  };
}
function bagShipmentDto(value: unknown): BagShipmentRecord {
  const shipment = value as LooseRecord;
  return {
    _id: String(shipment._id), awbNumber: String(shipment.awbNumber), currentStatus: String(shipment.currentStatus),
    currentBranch: nullableLocation(shipment.currentBranch), destinationBranch: nullableLocation(shipment.destinationBranch),
    receiverSnapshot: { city: String(shipment.receiverSnapshot?.city ?? "") },
  };
}

export async function listBags(actor: ActorContext, input: ListInput): Promise<BagListData> {
  assertPermission(actor, PERMISSIONS.bagView);
  const ids = await scopeBranchIds(actor);
  const filter: LooseRecord = anyBranchScope(ids, ["origin", "destination"]);
  if (input.code) filter.code = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  const [bags, total] = await Promise.all([
    BagOrContainer.find(filter).populate("origin destination", "name code city region").populate("activeManifest", "manifestNumber status")
      .sort({ createdAt: -1 }).skip(pageFilter(input).skip).limit(input.limit).lean(),
    BagOrContainer.countDocuments(filter),
  ]);
  return { bags: bags.map(bagDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getBag(id: string, actor: ActorContext): Promise<BagDetailData> {
  assertPermission(actor, PERMISSIONS.bagView);
  const bag = await BagOrContainer.findById(id).populate("origin destination", "name code city region").populate("activeManifest", "manifestNumber status").lean();
  if (!bag) throw new NotFoundError("Bag");
  const origin = bag.origin as unknown as { _id: unknown; region: unknown };
  const destination = bag.destination as unknown as { _id: unknown; region: unknown };
  if (!origin?._id || !destination?._id || (!canAccessBranch(actor, origin) && !canAccessBranch(actor, destination))) {
    throw new ForbiddenError("This bag is outside your assigned locations");
  }
  const shipments = await Shipment.find({ _id: { $in: bag.shipmentIds } })
    .select("awbNumber currentStatus currentBranch destinationBranch receiverSnapshot.city")
    .populate("currentBranch destinationBranch", "code name city region").lean();
  return { bag: bagDto(bag), shipments: shipments.map(bagShipmentDto) };
}

function manifestDto(value: unknown): ManifestRecord {
  const manifest = value as LooseRecord;
  return {
    _id: String(manifest._id), manifestNumber: String(manifest.manifestNumber), status: String(manifest.status),
    origin: locationLabel(manifest.origin), destination: locationLabel(manifest.destination),
    route: manifest.route?.code ? { _id: String(manifest.route._id), code: String(manifest.route.code), expectedTransitHours: manifest.route.expectedTransitHours } : null,
    vehicle: manifest.vehicle?.registrationNumber ? { _id: String(manifest.vehicle._id), registrationNumber: String(manifest.vehicle.registrationNumber), type: manifest.vehicle.type ? String(manifest.vehicle.type) : undefined } : null,
    driverSnapshot: manifest.driverSnapshot, bagIds: (manifest.bagIds ?? []).map(String),
    expectedParcelCount: Number(manifest.expectedParcelCount ?? 0), actualScannedParcelCount: Number(manifest.actualScannedParcelCount ?? 0),
    preDispatchReconciled: Boolean(manifest.preDispatchReconciled), dispatchOverrideReason: manifest.dispatchOverrideReason,
    dispatchTime: manifest.dispatchTime, receiptTime: manifest.receiptTime, createdAt: manifest.createdAt, updatedAt: manifest.updatedAt,
    discrepancies: (manifest.discrepancies ?? []).map((item: LooseRecord) => ({
      type: item.type ? String(item.type) : undefined, awbNumber: item.awbNumber ? String(item.awbNumber) : undefined,
      notes: String(item.notes ?? ""), resolved: Boolean(item.resolved), createdAt: item.createdAt,
    })),
    statusHistory: (manifest.statusHistory ?? []).map((item: LooseRecord) => ({
      status: String(item.status ?? ""), at: item.at, actorName: item.actorName ? String(item.actorName) : undefined,
      reason: item.reason ? String(item.reason) : undefined,
    })),
  };
}
function manifestItemDto(value: unknown): ManifestItemRecord {
  const item = value as LooseRecord;
  return {
    _id: String(item._id), awbNumber: item.awbNumber ? String(item.awbNumber) : undefined,
    expected: Boolean(item.expected), received: Boolean(item.received), status: String(item.status), scannedAt: item.scannedAt,
    exceptionType: item.exceptionType ? String(item.exceptionType) : undefined,
    shipment: item.shipment?.awbNumber ? {
      _id: String(item.shipment._id), awbNumber: String(item.shipment.awbNumber), currentStatus: String(item.shipment.currentStatus),
      activeBagId: item.shipment.activeBagOrContainer ? String(item.shipment.activeBagOrContainer) : null,
      receiverSnapshot: { city: String(item.shipment.receiverSnapshot?.city ?? "") },
    } : null,
    bag: item.bag?.code ? { _id: String(item.bag._id), code: String(item.bag.code), type: String(item.bag.type), shipmentCount: Number(item.bag.shipmentCount ?? 0) } : null,
  };
}

export async function listManifests(actor: ActorContext, input: ListInput): Promise<ManifestListData> {
  assertPermission(actor, PERMISSIONS.manifestView);
  const ids = await scopeBranchIds(actor);
  const filter: LooseRecord = anyBranchScope(ids, ["origin", "destination"]);
  if (input.code) filter.manifestNumber = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  const [manifests, total] = await Promise.all([
    Manifest.find(filter).populate("origin destination", "name code city region").populate("route", "code name expectedTransitHours")
      .populate("vehicle", "registrationNumber type").sort({ createdAt: -1 }).skip(pageFilter(input).skip).limit(input.limit).lean(),
    Manifest.countDocuments(filter),
  ]);
  return { manifests: manifests.map(manifestDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getManifest(id: string, actor: ActorContext): Promise<ManifestDetailData> {
  assertPermission(actor, PERMISSIONS.manifestView);
  const manifest = await Manifest.findById(id).populate("origin destination", "name code city region")
    .populate("route", "code name expectedTransitHours").populate("vehicle", "registrationNumber type").lean();
  if (!manifest) throw new NotFoundError("Manifest");
  const origin = manifest.origin as unknown as { _id: unknown; region: unknown };
  const destination = manifest.destination as unknown as { _id: unknown; region: unknown };
  if (!origin?._id || !destination?._id || (!canAccessBranch(actor, origin) && !canAccessBranch(actor, destination))) {
    throw new ForbiddenError("This manifest is outside your assigned locations");
  }
  const itemFilter = { manifest: manifest._id };
  const [items, itemTotal, bags] = await Promise.all([
    ManifestItem.find(itemFilter).populate("shipment", "awbNumber currentStatus activeBagOrContainer receiverSnapshot.city")
      .populate("bag", "code type shipmentCount").sort({ createdAt: 1 }).limit(5000).lean(),
    ManifestItem.countDocuments(itemFilter),
    BagOrContainer.find({ _id: { $in: manifest.bagIds } }).populate("origin destination", "name code city region").lean(),
  ]);
  return { manifest: manifestDto(manifest), items: items.map(manifestItemDto), itemTotal, bags: bags.map(bagDto) };
}

function deliveryRunDto(value: unknown): DeliveryRunRecord {
  const run = value as LooseRecord;
  return {
    _id: String(run._id), runNumber: String(run.runNumber), status: String(run.status), handoverStatus: String(run.handoverStatus),
    completionStatus: String(run.completionStatus), date: run.date, branch: locationLabel(run.branch),
    rider: personLabel(run.rider) ?? { _id: "", name: "Unknown rider" },
    vehicle: run.vehicle?.registrationNumber ? { _id: String(run.vehicle._id), registrationNumber: String(run.vehicle.registrationNumber), type: run.vehicle.type ? String(run.vehicle.type) : undefined } : null,
    cancelledReason: run.cancelledReason ? String(run.cancelledReason) : undefined, createdAt: run.createdAt, updatedAt: run.updatedAt,
  };
}
function deliveryRunItemDto(value: unknown, canViewCollections: boolean): DeliveryRunItemRecord {
  const item = value as LooseRecord;
  const shipment = item.shipment as LooseRecord | null;
  return {
    _id: String(item._id), awbNumber: String(item.awbNumber), status: String(item.status), handoverAt: item.handoverAt,
    outForDeliveryAt: item.outForDeliveryAt, completedAt: item.completedAt, returnedAt: item.returnedAt,
    notes: item.notes ? String(item.notes) : undefined, createdAt: item.createdAt, updatedAt: item.updatedAt,
    shipment: shipment?.awbNumber ? {
      _id: String(shipment._id), awbNumber: String(shipment.awbNumber), currentStatus: String(shipment.currentStatus),
      deliveryAttemptCount: Number(shipment.deliveryAttemptCount ?? 0),
      receiverSnapshot: {
        name: String(shipment.receiverSnapshot?.name ?? ""), mobile: String(shipment.receiverSnapshot?.mobile ?? ""),
        address: String(shipment.receiverSnapshot?.address ?? ""), city: String(shipment.receiverSnapshot?.city ?? ""),
        state: String(shipment.receiverSnapshot?.state ?? ""), pinCode: String(shipment.receiverSnapshot?.pinCode ?? ""),
      },
      parcelDetails: {
        category: shipment.parcelDetails?.category ? String(shipment.parcelDetails.category) : undefined,
        packages: shipment.parcelDetails?.packages === undefined ? undefined : Number(shipment.parcelDetails.packages),
        specialInstructions: shipment.parcelDetails?.specialInstructions ? String(shipment.parcelDetails.specialInstructions) : undefined,
      },
      ...(canViewCollections ? { payment: {
        paymentType: String(shipment.paymentSnapshot?.paymentType ?? ""), codAmount: Number(shipment.paymentSnapshot?.codAmount ?? 0),
        collectionDue: ["cod", "pending_manual"].includes(String(shipment.paymentSnapshot?.paymentType ?? "")) ? Number(shipment.paymentSnapshot?.amountDue ?? 0) : 0,
      } } : {}),
    } : null,
  };
}

export async function listDeliveryRuns(actor: ActorContext, input: ListInput): Promise<DeliveryRunListData> {
  assertPermission(actor, PERMISSIONS.deliveryView);
  // Riders use their explicit run assignment, not the admin active-location preference.
  const ids = actor.role === "delivery_rider" ? await authorizedScopeBranchIds(actor) : await scopeBranchIds(actor);
  const filter: LooseRecord = anyBranchScope(ids, ["branch"]);
  if (actor.role === "delivery_rider") filter.rider = actor.userId;
  if (input.code) filter.runNumber = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  const [runs, total] = await Promise.all([
    DeliveryRun.find(filter).populate("branch", "name code city region").populate("rider", "name phone")
      .populate("vehicle", "registrationNumber type").sort({ date: -1, createdAt: -1 }).skip(pageFilter(input).skip).limit(input.limit).lean(),
    DeliveryRun.countDocuments(filter),
  ]);
  return { runs: runs.map(deliveryRunDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getDeliveryRun(id: string, actor: ActorContext): Promise<DeliveryRunDetailData> {
  assertPermission(actor, PERMISSIONS.deliveryView);
  const run = await DeliveryRun.findById(id).populate("branch", "name code city region").populate("rider", "name phone")
    .populate("vehicle", "registrationNumber type").lean();
  if (!run) throw new NotFoundError("Delivery run");
  const branch = run.branch as unknown as { _id: unknown; region: unknown };
  const rider = run.rider as unknown as { _id: unknown };
  if (!branch?._id) throw new ForbiddenError("Delivery run location is unavailable");
  if (actor.role === "delivery_rider") {
    if (String(rider?._id) !== actor.userId) throw new ForbiddenError("This run is assigned to another rider");
    assertAssignedBranchAccess(actor, branch);
  } else {
    assertBranchAccess(actor, branch);
  }
  const itemFilter = { run: run._id };
  const [items, itemTotal] = await Promise.all([
    DeliveryRunItem.find(itemFilter).populate("shipment", "awbNumber currentStatus receiverSnapshot parcelDetails paymentSnapshot.paymentType paymentSnapshot.codAmount paymentSnapshot.amountDue deliveryAttemptCount")
      .sort({ createdAt: 1 }).limit(1000).lean(),
    DeliveryRunItem.countDocuments(itemFilter),
  ]);
  const canViewCollections = actor.role === "delivery_rider" || canViewCustomerFinance(actor);
  return { run: deliveryRunDto(run), items: items.map((item) => deliveryRunItemDto(item, canViewCollections)), itemTotal };
}

function returnDto(value: unknown): ReturnRecord {
  const record = value as LooseRecord;
  return {
    _id: String(record._id), returnNumber: String(record.returnNumber), status: String(record.status), reason: String(record.reason),
    shipment: shipmentLabel(record.shipment), fromBranch: locationLabel(record.fromBranch), toBranch: locationLabel(record.toBranch),
    requestedBy: personLabel(record.requestedBy) ?? { _id: "", name: "Unknown user" }, approvedBy: personLabel(record.approvedBy),
    customerApprovalRequired: Boolean(record.customerApprovalRequired), customerApprovedAt: record.customerApprovedAt,
    manifest: record.manifest ? { _id: String(record.manifest._id ?? record.manifest), manifestNumber: String(record.manifest.manifestNumber ?? "") } : null,
    history: (record.history ?? []).map((item: LooseRecord) => ({
      status: item.status ? String(item.status) : undefined, at: item.at, reason: item.reason ? String(item.reason) : undefined,
      note: item.note ? String(item.note) : undefined, receivedByName: item.receivedByName ? String(item.receivedByName) : undefined,
      customerApproved: item.customerApproved === undefined ? undefined : Boolean(item.customerApproved),
    })),
    createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}

export async function listReturns(actor: ActorContext, input: ListInput): Promise<ReturnListData> {
  assertPermission(actor, PERMISSIONS.returnManage);
  const filter: LooseRecord = anyBranchScope(await scopeBranchIds(actor), ["fromBranch", "toBranch"]);
  if (input.code) filter.returnNumber = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  if (input.awb) {
    const shipments = await Shipment.find({ awbNumber: new RegExp(escape(input.awb.toUpperCase()), "i") }).distinct("_id");
    filter.shipment = { $in: shipments };
  }
  const [records, total] = await Promise.all([
    ReturnToOriginRecord.find(filter).populate("shipment", "awbNumber currentStatus").populate("fromBranch toBranch", "name code city region")
      .populate("requestedBy approvedBy", "name phone").populate("manifest", "manifestNumber").sort({ createdAt: -1 })
      .skip(pageFilter(input).skip).limit(input.limit).lean(),
    ReturnToOriginRecord.countDocuments(filter),
  ]);
  return { returns: records.map(returnDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getReturn(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.returnManage);
  const record = await ReturnToOriginRecord.findById(id).populate("shipment", "awbNumber currentStatus")
    .populate("fromBranch toBranch", "name code city region").populate("requestedBy approvedBy", "name phone")
    .populate("manifest", "manifestNumber").lean();
  if (!record) throw new NotFoundError("Return record");
  const from = record.fromBranch as unknown as { _id: unknown; region: unknown };
  const to = record.toBranch as unknown as { _id: unknown; region: unknown };
  if (!from?._id || !to?._id || (!canAccessBranch(actor, from) && !canAccessBranch(actor, to))) {
    throw new ForbiddenError("This return is outside your assigned locations");
  }
  return returnDto(record);
}

function exceptionDto(value: unknown): ExceptionRecord {
  const record = value as LooseRecord;
  return {
    _id: String(record._id), caseNumber: String(record.caseNumber), type: String(record.type), severity: String(record.severity),
    status: String(record.status), notes: String(record.notes), branch: nullableLocation(record.branch),
    regionId: record.region ? String(record.region._id ?? record.region) : undefined,
    owner: personLabel(record.owner), resolvedBy: personLabel(record.resolvedBy), shipment: shipmentLabel(record.shipment),
    manifest: record.manifest ? { _id: String(record.manifest._id ?? record.manifest), manifestNumber: String(record.manifest.manifestNumber ?? "") } : null,
    bag: record.bag ? { _id: String(record.bag._id ?? record.bag), code: String(record.bag.code ?? "") } : null,
    awbNumber: record.awbNumber ? String(record.awbNumber) : undefined, attachmentCount: (record.attachments ?? []).length,
    resolutionAction: record.resolutionAction ? String(record.resolutionAction) : undefined,
    resolutionNotes: record.resolutionNotes ? String(record.resolutionNotes) : undefined, resolvedAt: record.resolvedAt,
    createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}

export async function listExceptions(actor: ActorContext, input: ListInput): Promise<ExceptionListData> {
  assertPermission(actor, PERMISSIONS.exceptionView);
  const ids = await scopeBranchIds(actor);
  const filter: LooseRecord = {};
  if (ids) {
    const clauses: LooseRecord[] = [];
    if (ids.length) clauses.push({ branch: { $in: ids } });
    if (actor.activeBranchId && ids.length) {
      const active = await Branch.findById(ids[0]).select("region").lean();
      const regionId = active ? String(active.region) : "";
      // Region-only cases must not re-admit a case assigned to another branch.
      if (regionId && await canAccessOperationalRegion(actor, regionId)) clauses.push({ branch: null, region: regionId });
    } else if (!actor.activeBranchId && actor.role === "regional_manager" && actor.regionIds.length) {
      clauses.push({ branch: null, region: { $in: actor.regionIds } });
    }
    if (clauses.length) filter.$or = clauses;
    else Object.assign(filter, emptyScopeFilter());
  }
  if (input.code) filter.caseNumber = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.awb) filter.awbNumber = new RegExp(escape(input.awb.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  const [records, total] = await Promise.all([
    ExceptionCase.find(filter).populate("branch", "name code city region").populate("shipment", "awbNumber currentStatus")
      .populate("manifest", "manifestNumber").populate("bag", "code").populate("owner resolvedBy", "name phone")
      .sort({ createdAt: -1 }).skip(pageFilter(input).skip).limit(input.limit).lean(),
    ExceptionCase.countDocuments(filter),
  ]);
  return { exceptions: records.map(exceptionDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getException(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.exceptionView);
  const record = await ExceptionCase.findById(id).populate("branch", "name code city region").populate("shipment", "awbNumber currentStatus")
    .populate("manifest", "manifestNumber").populate("bag", "code").populate("owner resolvedBy", "name phone").lean();
  if (!record) throw new NotFoundError("Exception case");
  const branch = record.branch as unknown as { _id: unknown; region: unknown; active?: boolean; archivedAt?: unknown } | null;
  if (branch?._id) {
    if (!canAccessBranch(actor, branch)) throw new ForbiddenError("This exception is outside your assigned locations or active location filter");
  } else if (!record.region || !await canAccessOperationalRegion(actor, String(record.region))) {
    throw new ForbiddenError("This exception is outside your assigned regions or active location filter");
  }
  return exceptionDto(record);
}

async function pickupFilter(actor: ActorContext, input: Pick<ListInput, "id" | "code" | "status">): Promise<LooseRecord> {
  const filter: LooseRecord = {};
  const global = ["super_admin", "national_operations"].includes(actor.role);
  // Global users have national scope only when no active location is selected.
  if (!global || actor.activeBranchId) {
    const ids = await scopeBranchIds(actor);
    const clauses: LooseRecord[] = [];
    if (ids?.length) clauses.push({ assignedBranch: { $in: ids } });
    if (global && actor.activeBranchId && ids?.length) {
      const active = await Branch.findById(ids[0]).select("state").lean();
      if (active) clauses.push({ assignedBranch: null, state: active.state });
    } else if (actor.role === "regional_manager" && actor.regionIds.length) {
      const regionalFilter: LooseRecord = { region: { $in: actor.regionIds }, active: true, archivedAt: { $exists: false } };
      if (actor.activeBranchId) {
        if (!ids?.length) return emptyScopeFilter();
        regionalFilter._id = ids[0];
      }
      const branches = await Branch.find(regionalFilter).select("state").lean();
      const states = [...new Set(branches.map((branch) => branch.state))];
      if (states.length) clauses.push({ assignedBranch: null, state: { $in: states } });
    }
    if (clauses.length) filter.$or = clauses;
    else Object.assign(filter, emptyScopeFilter());
  }
  if (input.code) filter.reference = new RegExp(escape(input.code.toUpperCase()), "i");
  if (input.status) filter.status = input.status;
  if (input.id) filter._id = input.id;
  return filter;
}
function pickupDto(value: unknown): PickupRequestRecord {
  const record = value as LooseRecord;
  return {
    _id: String(record._id), reference: String(record.reference), type: String(record.type), name: String(record.name),
    mobile: String(record.mobile), email: record.email ? String(record.email) : undefined, company: record.company ? String(record.company) : undefined,
    pickupAddress: record.pickupAddress ? String(record.pickupAddress) : undefined, city: String(record.city), state: String(record.state),
    pinCode: String(record.pinCode), preferredDate: record.preferredDate, parcelDescription: record.parcelDescription ? String(record.parcelDescription) : undefined,
    status: String(record.status), assignedBranch: nullableLocation(record.assignedBranch), notes: record.notes ? String(record.notes) : undefined,
    createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}

export async function listPickupRequests(actor: ActorContext, input: ListInput): Promise<PickupRequestListData> {
  assertPermission(actor, PERMISSIONS.pickupManage);
  const filter = await pickupFilter(actor, input);
  const [records, total] = await Promise.all([
    PickupRequest.find(filter).populate("assignedBranch", "name code city region").sort({ createdAt: -1 })
      .skip(pageFilter(input).skip).limit(input.limit).lean(),
    PickupRequest.countDocuments(filter),
  ]);
  return { requests: records.map(pickupDto), total, page: input.page, pages: pages(total, input.limit) };
}

export async function getPickupRequest(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.pickupManage);
  const filter = await pickupFilter(actor, { id });
  const record = await PickupRequest.findOne(filter).populate("assignedBranch", "name code city region").lean();
  if (!record) throw new NotFoundError("Pickup request");
  return pickupDto(record);
}
