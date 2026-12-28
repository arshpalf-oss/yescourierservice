import { Branch, Vehicle } from "@/models/core";
import { Shipment } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import { assertPermission, canViewCustomerFinance, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { NotFoundError } from "@/lib/domain/errors";
import { listAccessibleBranches, listAssignableRiders } from "@/lib/domain/queries";

/** Creation/assignment options only; every ID is revalidated by the mutation service. */
export async function deliveryOptions(actor: ActorContext, branchId?: string) {
  assertPermission(actor, PERMISSIONS.deliveryManage);
  if (branchId) {
    const selected = await Branch.findById(branchId).lean();
    if (!selected) throw new NotFoundError("Delivery branch");
    assertBranchAccess(actor, selected);
  }
  const accessible = await listAccessibleBranches(actor);
  const branches = accessible.filter((branch) => branch.capabilities.includes("delivery_branch") && (!branchId || String(branch._id) === branchId));
  const ids = branches.map((branch) => String(branch._id));
  const financialFields = canViewCustomerFinance(actor) ? " paymentSnapshot.paymentType paymentSnapshot.codAmount" : "";
  if (!ids.length) return { branches: [], riders: [], vehicles: [], shipments: [], shipmentTotal: 0 };
  const locationScope = (field: string) => ({ [field]: { $in: ids } });
  const [riders, vehicles, shipments, shipmentTotal] = await Promise.all([
    listAssignableRiders(actor, branchId),
    Vehicle.find({ branch: { $in: ids }, active: true, archivedAt: { $exists: false } }).select("registrationNumber type branch capacityNote").sort({ registrationNumber: 1 }).limit(500).lean(),
    Shipment.find({
      ...locationScope("currentBranch"), ...locationScope("destinationBranch"),
      $expr: { $eq: ["$currentBranch", "$destinationBranch"] },
      currentStatus: { $in: ["received_at_destination_branch", "delivery_attempt_failed", "held_at_branch"] },
      activeDeliveryRun: null, activeManifest: null, activeBagOrContainer: null,
      ...(branchId ? { currentBranch: branchId, destinationBranch: branchId } : {}),
    }).select(`awbNumber currentBranch destinationBranch currentStatus receiverSnapshot.city deliveryAttemptCount currentCustody.since bookingDate${financialFields}`)
      .sort({ bookingDate: 1 }).limit(500).lean(),
    Shipment.countDocuments({
      ...locationScope("currentBranch"), ...locationScope("destinationBranch"),
      $expr: { $eq: ["$currentBranch", "$destinationBranch"] },
      currentStatus: { $in: ["received_at_destination_branch", "delivery_attempt_failed", "held_at_branch"] },
      activeDeliveryRun: null, activeManifest: null, activeBagOrContainer: null,
      ...(branchId ? { currentBranch: branchId, destinationBranch: branchId } : {}),
    }),
  ]);
  return {
    branches: branches.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city })),
    riders: riders.filter((rider) => rider.branchIds.some((id) => ids.includes(String(id)))).map((rider) => ({
      _id: String(rider._id), name: rider.name, phone: rider.phone ? String(rider.phone) : undefined,
      branchIds: rider.branchIds.map(String),
    })),
    vehicles: vehicles.map((vehicle) => ({ _id: String(vehicle._id), registrationNumber: vehicle.registrationNumber, type: vehicle.type, branch: String(vehicle.branch), capacityNote: vehicle.capacityNote })),
    shipments: shipments.map((shipment) => ({
      _id: String(shipment._id), awbNumber: String(shipment.awbNumber), branch: String(shipment.currentBranch), currentStatus: String(shipment.currentStatus),
      receiverCity: String(shipment.receiverSnapshot?.city ?? ""), deliveryAttemptCount: Number(shipment.deliveryAttemptCount ?? 0),
      custodySince: shipment.currentCustody.since,
      ...(canViewCustomerFinance(actor) ? { paymentType: String(shipment.paymentSnapshot?.paymentType ?? ""), codAmount: Number(shipment.paymentSnapshot?.codAmount ?? 0) } : {}),
    })),
    shipmentTotal,
  };
}
