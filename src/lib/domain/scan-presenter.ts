import type { ShipmentStatus } from "@/types/domain";
import { nextStatuses } from "@/lib/domain/state-machine";

export function nextScanActions(status: ShipmentStatus): string[] {
  const actions: string[] = [];
  if (["booked", "pickup_requested", "picked_up"].includes(status)) actions.push("accept_origin");
  if (status === "received_at_origin_branch") actions.push("inward");
  if (["inward_received", "received_at_transit_hub", "received_at_destination_branch", "held_at_branch"].includes(status)) actions.push("sort");
  if (status === "sorted" || status === "return_initiated") actions.push("assign_bag", "assign_manifest");
  if (status === "bagged") actions.push("assign_manifest", "remove_from_bag");
  if (status === "manifested") actions.push("dispatch_manifest", "remove_from_manifest");
  if (status === "received_at_destination_branch" || status === "delivery_attempt_failed" || status === "held_at_branch") actions.push("assign_delivery");
  if (status === "assigned_for_delivery") actions.push("hand_over");
  if (status === "out_for_delivery") actions.push("deliver", "fail", "receive_from_rider");
  if (status === "delivery_attempt_failed") actions.push("return_to_branch", "initiate_return");
  return [...new Set(actions)];
}

export function scanPresentation(status: ShipmentStatus, awbNumber: string) {
  return { awbNumber, currentStatus: status, nextValidActions: nextScanActions(status), availableTransitions: nextStatuses(status) };
}
