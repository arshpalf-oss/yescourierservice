import type { ClientSession } from "mongoose";
import { ShipmentEvent, type IShipment } from "@/models/operations";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import { CUSTOMER_STATUS_GROUPS } from "@/types/domain";

export async function appendShipmentEvent(input: {
  shipment: IShipment & { _id: unknown }; actor: ActorContext; eventType: string; toStatus: ShipmentStatus;
  locationId?: string; locationCity?: string; description: string; customerMessage?: string; publicSafe?: boolean;
  metadata?: Record<string, unknown>; reason?: string; idempotencyKey?: string; fromStatus?: string;
}, session?: ClientSession) {
  const [event] = await ShipmentEvent.create([{
    shipment: input.shipment._id, awbNumber: input.shipment.awbNumber, eventType: input.eventType,
    fromStatus: input.fromStatus ?? input.shipment.currentStatus, toStatus: input.toStatus,
    location: input.locationId, locationCity: input.locationCity,
    actor: { id: input.actor.userId, name: input.actor.name, role: input.actor.role },
    custody: input.shipment.currentCustody, description: input.description,
    customerMessage: input.customerMessage ?? CUSTOMER_STATUS_GROUPS[input.toStatus], publicSafe: input.publicSafe ?? true,
    metadata: input.metadata, reason: input.reason, correlationId: input.actor.requestId, idempotencyKey: input.idempotencyKey,
  }], session ? { session } : undefined);
  return event;
}
