import type { ShipmentStatus } from "@/types/domain";
import { ConflictError } from "@/lib/domain/errors";

export const TERMINAL_STATUSES: ShipmentStatus[] = ["delivered", "returned_to_sender", "cancelled"];

/**
 * Baseline transitions. Services apply additional custody, location and permission guards.
 * Overrides never edit history: they append a new event with the actor and reason.
 */
export const STATE_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  draft: ["booked", "cancelled"],
  booked: ["pickup_requested", "pickup_assigned", "received_at_origin_branch", "cancelled"],
  pickup_requested: ["pickup_assigned", "received_at_origin_branch", "cancelled"],
  pickup_assigned: ["picked_up", "cancelled"],
  picked_up: ["received_at_origin_branch", "lost_or_damaged_investigation"],
  received_at_origin_branch: ["inward_received", "returned_to_sender", "lost_or_damaged_investigation"],
  inward_received: ["sorted", "held_at_branch", "lost_or_damaged_investigation"],
  sorted: ["bagged", "manifested", "held_at_branch", "return_initiated", "lost_or_damaged_investigation"],
  bagged: ["manifested", "sorted", "return_initiated", "held_at_branch", "lost_or_damaged_investigation"],
  manifested: ["dispatched", "return_in_transit", "bagged", "sorted", "return_initiated", "lost_or_damaged_investigation"],
  dispatched: ["received_at_transit_hub", "received_at_destination_branch", "lost_or_damaged_investigation"],
  received_at_transit_hub: ["sorted", "manifested", "held_at_branch", "lost_or_damaged_investigation"],
  received_at_destination_branch: ["assigned_for_delivery", "sorted", "held_at_branch", "return_initiated", "lost_or_damaged_investigation"],
  assigned_for_delivery: ["out_for_delivery", "received_at_destination_branch", "held_at_branch", "lost_or_damaged_investigation"],
  out_for_delivery: ["delivered", "delivery_attempt_failed", "received_at_destination_branch", "held_at_branch", "lost_or_damaged_investigation"],
  delivered: [],
  delivery_attempt_failed: ["assigned_for_delivery", "held_at_branch", "return_initiated", "received_at_destination_branch", "lost_or_damaged_investigation"],
  held_at_branch: ["assigned_for_delivery", "sorted", "return_initiated", "received_at_destination_branch", "lost_or_damaged_investigation"],
  return_initiated: ["bagged", "manifested", "return_in_transit", "cancelled", "lost_or_damaged_investigation"],
  return_in_transit: ["received_at_origin_branch", "received_at_transit_hub", "lost_or_damaged_investigation"],
  returned_to_sender: [],
  cancelled: [],
  lost_or_damaged_investigation: ["received_at_origin_branch", "inward_received", "sorted", "received_at_transit_hub", "received_at_destination_branch", "held_at_branch", "return_initiated", "returned_to_sender", "cancelled"],
};

// Damage, loss and investigation can be recorded from every non-terminal custody state.
for (const status of Object.keys(STATE_TRANSITIONS) as ShipmentStatus[]) {
  if (!TERMINAL_STATUSES.includes(status) && status !== "lost_or_damaged_investigation" && !STATE_TRANSITIONS[status].includes("lost_or_damaged_investigation")) {
    STATE_TRANSITIONS[status].push("lost_or_damaged_investigation");
  }
}

export function assertTransition(from: ShipmentStatus, to: ShipmentStatus, override = false): void {
  if (from === to) throw new ConflictError(`Shipment is already ${from.replaceAll("_", " ")}`);
  if (TERMINAL_STATUSES.includes(from)) {
    throw new ConflictError(`Terminal shipment status ${from.replaceAll("_", " ")} cannot be changed; append a new shipment instead`);
  }
  if (!override && !STATE_TRANSITIONS[from]?.includes(to)) {
    throw new ConflictError(`Cannot move a shipment from ${from.replaceAll("_", " ")} to ${to.replaceAll("_", " ")}`);
  }
}

export function nextStatuses(status: ShipmentStatus): ShipmentStatus[] {
  return STATE_TRANSITIONS[status] ?? [];
}
