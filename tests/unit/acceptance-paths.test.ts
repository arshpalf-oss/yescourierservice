import { describe, expect, it } from 'vitest';
import { assertTransition } from '@/domain/lifecycle';
import type { ShipmentStatus } from '@/types/domain';
function assertPath(path: ShipmentStatus[]) { for (let index=1; index<path.length; index++) assertTransition(path[index-1],path[index]); }
describe('acceptance journey transition paths',()=>{
 it('supports booking through an intermediate transit hub to delivery',()=>{assertPath(['booked','received_at_origin_branch','inward_received','sorted','manifested','dispatched','received_at_transit_hub','inward_received','sorted','manifested','dispatched','received_at_destination_branch','assigned_for_delivery','out_for_delivery','delivered']);});
 it('supports failed attempt, hold, return-to-origin and terminal receipt',()=>{assertPath(['booked','received_at_origin_branch','inward_received','sorted','manifested','dispatched','received_at_destination_branch','assigned_for_delivery','out_for_delivery','delivery_attempt_failed','held_at_branch','return_initiated','return_in_transit','returned_to_sender']);});
 it('rejects delivery without assignment/out-for-delivery and return without a failure disposition',()=>{expect(()=>assertTransition('received_at_destination_branch','delivered')).toThrow();expect(()=>assertTransition('out_for_delivery','returned_to_sender')).toThrow();});
});
