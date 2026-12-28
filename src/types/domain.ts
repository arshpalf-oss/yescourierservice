export const ROLES = [
  "super_admin",
  "national_operations",
  "regional_manager",
  "branch_manager",
  "hub_manager",
  "booking_staff",
  "hub_staff",
  "dispatcher",
  "delivery_rider",
  "customer_support",
  "finance",
  "auditor",
] as const;
export type Role = (typeof ROLES)[number];

export const SHIPMENT_STATUSES = [
  "draft", "booked", "pickup_requested", "pickup_assigned", "picked_up",
  "received_at_origin_branch", "inward_received", "sorted", "bagged", "manifested",
  "dispatched", "received_at_transit_hub", "received_at_destination_branch",
  "assigned_for_delivery", "out_for_delivery", "delivered", "delivery_attempt_failed",
  "held_at_branch", "return_initiated", "return_in_transit", "returned_to_sender",
  "cancelled", "lost_or_damaged_investigation",
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const LOCATION_CAPABILITIES = [
  "booking_counter", "pickup_operations", "origin_branch", "sorting_hub",
  "transit_hub", "delivery_branch", "returns_branch", "warehousing_only",
] as const;
export type LocationCapability = (typeof LOCATION_CAPABILITIES)[number];

export const BAG_TYPES = ["bag", "sack", "carton", "container", "loose_dispatch", "custom"] as const;
export const MANIFEST_STATUSES = ["draft", "sealed", "dispatched", "received", "reconciled", "closed", "cancelled"] as const;
export const DELIVERY_RUN_STATUSES = ["draft", "assigned", "handed_over", "in_progress", "completed", "reconciled", "cancelled"] as const;
export const CUSTOMER_TYPES = ["walk_in", "regular", "credit_approved", "cod_approved"] as const;
export const PAYMENT_TYPES = ["paid_counter", "credit", "cod", "pending_manual"] as const;

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  national_operations: "National Operations Manager",
  regional_manager: "Regional Manager",
  branch_manager: "Branch Manager",
  hub_manager: "Hub Manager",
  booking_staff: "Booking Counter Staff",
  hub_staff: "Sorting / Hub Staff",
  dispatcher: "Dispatcher",
  delivery_rider: "Delivery Rider",
  customer_support: "Customer Support Staff",
  finance: "Finance / Billing Staff",
  auditor: "Read-only Auditor",
};

export const STATUS_LABELS: Record<ShipmentStatus, string> = {
  draft: "Draft",
  booked: "Booked",
  pickup_requested: "Pickup requested",
  pickup_assigned: "Pickup assigned",
  picked_up: "Picked up",
  received_at_origin_branch: "Accepted at origin",
  inward_received: "Inward received",
  sorted: "Sorted",
  bagged: "Bagged",
  manifested: "Manifested",
  dispatched: "In transit",
  received_at_transit_hub: "Received at transit hub",
  received_at_destination_branch: "Reached destination branch",
  assigned_for_delivery: "Assigned for delivery",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivery_attempt_failed: "Delivery attempt unsuccessful",
  held_at_branch: "Held at branch",
  return_initiated: "Return initiated",
  return_in_transit: "Returning to origin",
  returned_to_sender: "Returned to sender",
  cancelled: "Cancelled",
  lost_or_damaged_investigation: "Under investigation",
};

export const CUSTOMER_STATUS_GROUPS: Record<ShipmentStatus, string> = {
  draft: "Booking started",
  booked: "Booking confirmed",
  pickup_requested: "Pickup requested",
  pickup_assigned: "Pickup arranged",
  picked_up: "Parcel collected",
  received_at_origin_branch: "Parcel accepted",
  inward_received: "Parcel received",
  sorted: "Parcel being processed",
  bagged: "Parcel being prepared for transit",
  manifested: "Parcel prepared for dispatch",
  dispatched: "In transit",
  received_at_transit_hub: "In transit",
  received_at_destination_branch: "Arrived at destination city",
  assigned_for_delivery: "Preparing for delivery",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivery_attempt_failed: "Delivery attempt unsuccessful",
  held_at_branch: "Held at destination branch",
  return_initiated: "Return initiated",
  return_in_transit: "Returning to origin",
  returned_to_sender: "Returned to sender",
  cancelled: "Cancelled",
  lost_or_damaged_investigation: "Delivery support is reviewing this shipment",
};

export interface ActorContext {
  userId: string;
  name: string;
  email: string;
  role: Role;
  branchIds: string[];
  regionIds: string[];
  permissions: string[];
  /** Validated active location preference; never expands the assigned scope. */
  activeBranchId?: string;
  requestId: string;
}

export interface AddressSnapshot {
  name: string;
  mobile: string;
  email?: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
}

export interface PublicTrackingEvent {
  status: ShipmentStatus;
  label: string;
  description: string;
  city?: string;
  timestamp: string;
}

export interface PublicTracking {
  awbNumber: string;
  status: ShipmentStatus;
  statusLabel: string;
  bookingDate: string;
  latestUpdate: string;
  city?: string;
  estimatedDeliveryMessage?: string;
  timeline: PublicTrackingEvent[];
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
