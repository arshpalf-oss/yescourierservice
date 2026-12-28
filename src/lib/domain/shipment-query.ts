import { Branch, type IBranch } from "@/models/core";
import { Shipment, ShipmentEvent } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import { assertActiveAssignedBranchAccess, assertBranchAccess } from "@/lib/auth/scope";
import { NotFoundError, ForbiddenError } from "@/lib/domain/errors";

export async function getShipmentForActor(awbOrId: string, actor: ActorContext, events = false) {
  const query = /^[a-f\d]{24}$/i.test(awbOrId) ? { _id: awbOrId } : { awbNumber: awbOrId.trim().toUpperCase() };
  const shipment = await Shipment.findOne(query).lean();
  if (!shipment) throw new NotFoundError("Shipment");
  const [origin, current, destination] = await Promise.all([
    Branch.findById(shipment.originBranch).lean(), Branch.findById(shipment.currentBranch).lean(), Branch.findById(shipment.destinationBranch).lean(),
  ]);
  const authorizedBranch = origin ?? current ?? destination;
  if (!authorizedBranch) throw new NotFoundError("Branch");
  if (actor.role === "delivery_rider") {
    const { DeliveryRun, DeliveryRunItem } = await import("@/models/delivery");
    let run = shipment.activeDeliveryRun ? await DeliveryRun.findById(shipment.activeDeliveryRun).lean() : null;
    if (!shipment.activeDeliveryRun) {
      const item = await DeliveryRunItem.findOne({ shipment: shipment._id }).sort({ updatedAt: -1 }).lean();
      run = item ? await DeliveryRun.findById(item.run).lean() : null;
    }
    if (!run || String(run.rider) !== actor.userId) throw new ForbiddenError("Rider access is limited to shipments assigned to you");
    const branch = await Branch.findOne({ _id: run.branch, active: true, archivedAt: { $exists: false } }).lean();
    if (!branch) throw new ForbiddenError("The assigned delivery branch is not active");
    assertActiveAssignedBranchAccess(actor, branch);
  } else {
    const candidates = [origin, current, destination].filter((branch): branch is NonNullable<typeof branch> => Boolean(branch));
    if (!candidates.some((branch) => {
      try { assertBranchAccess(actor, branch as IBranch & { _id: unknown }); return true; } catch { return false; }
    })) throw new ForbiddenError("This shipment is outside your assigned locations");
  }
  const timeline = events ? await ShipmentEvent.find({ shipment: shipment._id }).sort({ createdAt: 1 }).lean() : [];
  return { shipment, origin, current, destination, timeline };
}
