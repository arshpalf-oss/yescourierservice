import { CUSTOMER_STATUS_GROUPS, type PublicTracking, type ShipmentStatus } from "@/types/domain";

interface TrackingEventProjection {
  toStatus: ShipmentStatus;
  customerMessage?: string;
  publicSafe?: boolean;
  createdAt: Date | string;
  locationCity?: string;
}

interface TrackingShipmentProjection {
  awbNumber: string;
  currentStatus: ShipmentStatus;
  bookingDate: Date | string;
  updatedAt: Date | string;
  expectedDeliveryDate?: Date | string | null;
  estimatedDeliveryMessage?: string;
  destinationCity?: string;
  currentCity?: string;
}

/** Explicit allow-list: never spread internal shipment/event documents into this DTO. */
export function toPublicTracking(shipment: TrackingShipmentProjection, events: TrackingEventProjection[]): PublicTracking {
  const safeEvents = events.filter((event) => event.publicSafe !== false);
  const latest = safeEvents.at(-1);
  const estimated = shipment.expectedDeliveryDate
    ? `Estimated delivery by ${new Date(shipment.expectedDeliveryDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}`
    : undefined;

  return {
    awbNumber: shipment.awbNumber,
    status: shipment.currentStatus,
    statusLabel: CUSTOMER_STATUS_GROUPS[shipment.currentStatus],
    bookingDate: new Date(shipment.bookingDate).toISOString(),
    latestUpdate: new Date(latest?.createdAt ?? shipment.updatedAt).toISOString(),
    city: shipment.currentCity || shipment.destinationCity,
    estimatedDeliveryMessage: shipment.currentStatus === "delivered" || shipment.currentStatus === "cancelled" ? undefined : estimated,
    timeline: safeEvents.map((event) => ({
      status: event.toStatus,
      label: CUSTOMER_STATUS_GROUPS[event.toStatus],
      description: CUSTOMER_STATUS_GROUPS[event.toStatus],
      city: event.locationCity,
      timestamp: new Date(event.createdAt).toISOString(),
    })).reverse(),
  };
}
