import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import { Shipment, ShipmentEvent, AdminAuditLog, Branch } from '@/models';
import { requireActor } from '@/lib/auth';
import { apiError, AppError } from '@/lib/errors';
import { assertTransition } from '@/domain/lifecycle';
import type { ShipmentStatus } from '@/types/domain';
import { enforceRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
const schema = z.object({ awb: z.string().regex(/^YCS-[0-9]{4}-[A-F0-9]{8}$/), branchId: z.string(), toStatus: z.enum(['received_at_origin_branch', 'inward_received', 'sorted', 'held_at_branch', 'lost_or_damaged_investigation']), notes: z.string().trim().max(500).optional(), idempotencyKey: z.string().min(8).max(100) });

export async function POST(req: Request) {
  let session: mongoose.ClientSession | undefined;
  try {
    const actor = await requireActor(['super_admin', 'national_ops_manager', 'regional_manager', 'branch_manager', 'hub_manager', 'booking_counter_staff', 'sorting_hub_staff', 'dispatcher']);
    await enforceRateLimit('scan', actor.id, 120, 60 * 1000);
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return Response.json({ error: { code: 'VALIDATION', message: 'Invalid scan request', details: parsed.error.flatten() } }, { status: 422 });
    const { awb, branchId, toStatus, idempotencyKey } = parsed.data;
    const isGlobal = ['super_admin', 'national_ops_manager'].includes(actor.role);
    if (!isGlobal && !actor.branchIds.includes(branchId)) throw new AppError('SCOPE_DENIED', 'Scan branch is outside your scope', 403);
    if (toStatus === 'lost_or_damaged_investigation' && (!parsed.data.notes || !['super_admin', 'national_ops_manager', 'regional_manager', 'branch_manager', 'hub_manager'].includes(actor.role))) throw new AppError('INVESTIGATION_AUTH_REQUIRED', 'Manager approval and an investigation reason are required', 403);
    await connectDB();
    const branch = await Branch.findOne({ _id: branchId, active: true }).lean();
    if (!branch) throw new AppError('BRANCH_INVALID', 'Active branch required', 422);
    session = await mongoose.startSession();
    let response: { awb: string; status: string; duplicate: boolean } | undefined;
    await session.withTransaction(async () => {
      const existing = await ShipmentEvent.findOne({ correlationId: idempotencyKey }).session(session!).lean().exec() as any;
      if (existing) {
        if (existing.awb !== awb || existing.newStatus !== toStatus) throw new AppError('IDEMPOTENCY_CONFLICT', 'Idempotency key already used for another shipment', 409);
        response = { awb, status: existing.newStatus, duplicate: true };
        return;
      }
      const scope: Record<string, unknown> = { awb };
      if (!isGlobal) scope.currentBranchId = { $in: actor.branchIds };
      const shipment = await Shipment.findOne(scope).session(session!).exec() as any;
      if (!shipment) throw new AppError('NOT_FOUND', 'Shipment not found', 404);
      if (shipment.currentBranchId && String(shipment.currentBranchId) !== branchId) throw new AppError('UNEXPECTED_BRANCH', 'Shipment scanned at an unexpected branch', 409);
      if (shipment.activeManifestId) throw new AppError('MANIFEST_RECEIPT_REQUIRED', 'Manifest contents must be received and reconciled through the manifest workflow', 409);
      assertTransition(shipment.status as ShipmentStatus, toStatus as ShipmentStatus);
      const oldStatus = shipment.status;
      const updated = await Shipment.updateOne({ _id: shipment._id, status: oldStatus, activeManifestId: { $exists: false } }, { $set: { status: toStatus, currentBranchId: branchId, 'custody.type': 'branch', 'custody.ownerId': null } }).session(session!);
      if (updated.modifiedCount !== 1) throw new AppError('CONCURRENT_UPDATE', 'Shipment changed; scan again', 409);
      await ShipmentEvent.create([{ shipmentId: shipment._id, awb, oldStatus, newStatus: toStatus, branchId, actorId: actor.id, notes: parsed.data.notes, correlationId: idempotencyKey, publicMessage: toStatus.replaceAll('_', ' ') }], { session });
      await AdminAuditLog.create([{ actorId: actor.id, action: 'shipment.scan', entityType: 'Shipment', entityId: shipment._id, branchId, correlationId: idempotencyKey, metadata: { from: oldStatus, to: toStatus } }], { session });
      response = { awb, status: toStatus, duplicate: false };
    });
    return Response.json(response);
  } catch (error) { return apiError(error); }
  finally { await session?.endSession(); }
}
