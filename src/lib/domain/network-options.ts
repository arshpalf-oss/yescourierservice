import { Branch, Route, Vehicle } from "@/models/core";
import type { ActorContext } from "@/types/domain";
import { anyBranchScope, listAccessibleBranches, scopeBranchIds } from "@/lib/domain/queries";

/** Options for creation forms. Destination readability does not grant destination mutation scope. */
export async function networkOptions(actor: ActorContext) {
  const [accessible, ids] = await Promise.all([listAccessibleBranches(actor), scopeBranchIds(actor)]);
  const originIds = new Set(accessible.map((branch) => String(branch._id)));
  const routeDocs = await Route.find({ active: true, archivedAt: { $exists: false }, ...anyBranchScope(ids, ["origin"]) }).select("origin destination code expectedTransitHours vehicle").sort({ code: 1 }).lean();
  const routes = routeDocs.filter((route) => originIds.has(String(route.origin))).map((route) => ({ _id: String(route._id), origin: String(route.origin), destination: String(route.destination), code: route.code, expectedTransitHours: route.expectedTransitHours, vehicle: route.vehicle ? String(route.vehicle) : undefined }));
  const destinationIds = routes.map((route) => route.destination);
  const branchDocs = await Branch.find({ _id: { $in: [...originIds, ...destinationIds] }, active: true, archivedAt: { $exists: false } }).select("name code city state locationType capabilities").sort({ code: 1 }).lean();
  const vehicles = await Vehicle.find({ branch: { $in: [...originIds] }, active: true, archivedAt: { $exists: false } }).select("registrationNumber type branch capacityNote").sort({ registrationNumber: 1 }).lean();
  return {
    branches: branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, state: branch.state, locationType: branch.locationType, capabilities: branch.capabilities })),
    routes,
    vehicles: vehicles.map((vehicle) => ({ _id: String(vehicle._id), registrationNumber: vehicle.registrationNumber, type: vehicle.type, branch: String(vehicle.branch), capacityNote: vehicle.capacityNote })),
  };
}
