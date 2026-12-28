import { PERMISSIONS, assertPermission, hasPermission } from "@/lib/permissions";
import { apiJson, apiRoute } from "@/lib/security/http";
import { ValidationError } from "@/lib/domain/errors";
import { Branch, Shipment } from "@/models";
import { scopeBranchIds, anyBranchScope } from "@/lib/domain/queries";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const query = String(request.nextUrl.searchParams.get("query") ?? "").trim();
  if (query.length < 2 || query.length > 80) throw new ValidationError("Enter between 2 and 80 characters");
  const shipmentAllowed = hasPermission(actor, PERMISSIONS.shipmentView);
  assertPermission(actor, shipmentAllowed ? PERMISSIONS.shipmentView : PERMISSIONS.customerView);
  const ids = await scopeBranchIds(actor);
  const pattern = new RegExp(escapeRegExp(query), "i");
  const branchScope = anyBranchScope(ids, ["_id"]);
  const branches = await Branch.find({ $and: [branchScope, { active: true, archivedAt: { $exists: false } }, { $or: [{ name: pattern }, { code: pattern }, { city: pattern }] }] })
    .select("name code city state").sort({ name: 1 }).limit(8).lean();
  const shipmentScope = anyBranchScope(ids, ["originBranch", "currentBranch", "destinationBranch"]);
  const shipments = shipmentAllowed && /^[A-Za-z0-9/-]{3,40}$/.test(query) ? await Shipment.find({ $and: [shipmentScope, { $or: [{ awbNumber: new RegExp(`^${escapeRegExp(query)}`, "i") }] }] })
    .select("awbNumber currentStatus receiverSnapshot.city receiverSnapshot.name updatedAt").sort({ updatedAt: -1 }).limit(6).lean() : [];
  return apiJson({ shipments: shipments.map((shipment) => ({ ...shipment, destinationCity: shipment.receiverSnapshot?.city })), branches }, 200, requestId);
});

function escapeRegExp(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
