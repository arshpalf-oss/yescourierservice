import { Types, type ClientSession } from "mongoose";
import { Shipment, type IShipment } from "@/models/operations";
import type { ActorContext, ShipmentStatus } from "@/types/domain";
import { assertTransition } from "@/lib/domain/state-machine";
import { ConflictError, ValidationError } from "@/lib/domain/errors";
import { appendShipmentEvent } from "@/lib/domain/events";

export interface TransitionInput {
  shipment: IShipment & { _id: unknown }; actor: ActorContext; toStatus: ShipmentStatus; eventType: string;
  session: ClientSession; branchId?: string; branchName?: string; custodyType?: "branch" | "hub" | "rider" | "in_transit" | "customer";
  custodyId?: string; description: string; customerMessage?: string; publicSafe?: boolean; reason?: string;
  idempotencyKey?: string; metadata?: Record<string, unknown>; override?: boolean;
  set?: Record<string, unknown>; unset?: Record<string, unknown>; conditions?: Record<string, unknown>;
}

/** Compare-and-set status/version plus event insert in the caller's transaction. */
export async function transitionShipment(input: TransitionInput) {
  const from = input.shipment.currentStatus as ShipmentStatus;
  assertTransition(from, input.toStatus, input.override);
  if (input.override && !input.reason?.trim()) throw new ValidationError("An override reason is required");
  const now = new Date();
  const custody = input.custodyType ? {
    type: input.custodyType, id: input.custodyId ? new Types.ObjectId(input.custodyId) : undefined, name: input.branchName ?? input.shipment.currentCustody.name, since: now,
  } : input.shipment.currentCustody;
  const updated = await Shipment.findOneAndUpdate(
    { _id: input.shipment._id, currentStatus: from, version: input.shipment.version, ...input.conditions },
    {
      $set: {
        currentStatus: input.toStatus, currentCustody: custody,
        ...(input.branchId ? { currentBranch: input.branchId } : {}), ...input.set,
      },
      ...(input.unset ? { $unset: input.unset } : {}), $inc: { version: 1 },
    },
    { new: true, session: input.session },
  );
  if (!updated) throw new ConflictError("Shipment changed concurrently or no longer meets the custody requirements. Reload and try again.");
  await appendShipmentEvent({
    shipment: { ...input.shipment, currentStatus: input.toStatus, currentCustody: custody }, actor: input.actor,
    eventType: input.eventType, toStatus: input.toStatus, fromStatus: from, locationId: input.branchId,
    locationCity: input.metadata?.locationCity as string | undefined, description: input.description,
    customerMessage: input.customerMessage, publicSafe: input.publicSafe, reason: input.reason,
    idempotencyKey: input.idempotencyKey, metadata: input.metadata,
  }, input.session);
  return updated;
}
