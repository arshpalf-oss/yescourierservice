import type { ShipmentStatus } from '@/types/domain';

/** Resolve a manifest leg receipt without losing the shipment's final destination. */
export function receiptStatus(finalDestinationId: string, receivingLocationId: string): Extract<ShipmentStatus, 'received_at_transit_hub' | 'received_at_destination_branch'> {
  return finalDestinationId === receivingLocationId ? 'received_at_destination_branch' : 'received_at_transit_hub';
}
