import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { createBooking } from '@/domain/booking';
import { bookingSchema } from '@/lib/validation';
import { Shipment, ShipmentEvent } from '@/models';
import { randomUUID } from 'node:crypto';
import { requireActor } from '@/lib/auth';
import { apiError, AppError } from '@/lib/errors';
import { AdminAuditLog, Branch, PickupRequest, User } from '@/models';
export const runtime = 'nodejs';
const updateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('contacted'), note: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('closed'), note: z.string().trim().min(5).max(500) }),
  z.object({ action: z.literal('assign'), branchId: z.string(), riderId: z.string(), scheduledAt: z.string().datetime() }),
  z.object({ action: z.literal('collected'), note: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('convert'), receiver: bookingSchema.shape.receiver, destinationBranchId: z.string(), serviceType: z.enum(['standard','express']), packages: z.number().int().min(1).max(100), actualWeightKg: z.number().positive().max(500), volumetricWeightKg: z.number().positive().max(500).optional(), parcelCategory: z.string().trim().min(2).max(80).default('parcel'), declaredValuePaise: z.number().int().nonnegative().max(100000000), paymentType: z.enum(['prepaid','cash','credit','cod']), customerId: z.string().optional(), codAmountPaise: z.number().int().nonnegative().optional(), internalNotes: z.string().max(1000).optional() }),
]);
export async function GET() {
  try {
    const actor = await requireActor(['super_admin','national_ops_manager','regional_manager','branch_manager','hub_manager','customer_support_staff','booking_counter_staff','delivery_rider']);
    await connectDB();
    const filter: any = {};
    if (actor.role === 'delivery_rider') filter.assignedRiderId = actor.id;
    else if (!['super_admin','national_ops_manager'].includes(actor.role)) {
      const branches = await Branch.find({ _id: { $in: actor.branchIds }, active: true }).select('city').lean().exec() as { city?: string }[];
      const cities = branches.map(branch => branch.city).filter((city): city is string => Boolean(city));
      if (!cities.length) return Response.json({ requests: [] });
      filter.$or = [{ city: { $in: cities } }, { branchId: { $in: actor.branchIds } }];
    }
    const rows = await PickupRequest.find(filter).sort({ createdAt: -1 }).limit(200).lean().exec() as any[];
    const riders = await User.find({ _id: { $in: rows.map(row => row.assignedRiderId).filter(Boolean) } }).select('displayName').lean().exec() as any[];
    const riderNames = new Map(riders.map(rider => [String(rider._id), rider.displayName]));
    return Response.json({ requests: rows.map(row => ({ id: String(row._id), name: row.name, phone: row.phone, email: row.email || '', address: row.address, city: row.city, pin: row.pin, parcelSummary: row.parcelSummary || '', status: row.status, branchId: row.branchId ? String(row.branchId) : '', riderId: row.assignedRiderId ? String(row.assignedRiderId) : '', riderName: row.assignedRiderId ? riderNames.get(String(row.assignedRiderId)) || '' : '', scheduledAt: row.scheduledAt, collectedAt: row.collectedAt, shipmentId: row.shipmentId ? String(row.shipmentId) : '', shipmentAwb: row.shipmentAwb || '', createdAt: row.createdAt })) });
  } catch (error) { return apiError(error); }
}
export async function PATCH(request: Request) {
  try {
    const actor = await requireActor(['super_admin','national_ops_manager','regional_manager','branch_manager','hub_manager','customer_support_staff','booking_counter_staff','delivery_rider','dispatcher']);
    const parsed = updateSchema.safeParse(await request.json());
    const id = new URL(request.url).searchParams.get('id');
    if (!parsed.success || !id) return Response.json({ error: { code: 'VALIDATION', message: 'Pickup request ID and valid action are required', details: parsed.success ? undefined : parsed.error.flatten() } }, { status: 422 });
    await connectDB();
    const row = await PickupRequest.findById(id);
    if (!row) throw new AppError('NOT_FOUND', 'Pickup request not found', 404);
    if (parsed.data.action === 'convert') {
      if (!['super_admin','national_ops_manager','regional_manager','branch_manager','booking_counter_staff'].includes(actor.role)) throw new AppError('FORBIDDEN','Only authorized counter staff or managers may convert a collected pickup',403);
      if (row.status !== 'collected' || !row.branchId) throw new AppError('INVALID_STATE','Pickup must be collected and assigned to a branch before booking',409);
      if (!['super_admin','national_ops_manager'].includes(actor.role) && !actor.branchIds.includes(String(row.branchId))) throw new AppError('SCOPE_DENIED','Pickup is outside your branch scope',403);
      const input = bookingSchema.safeParse({ sender: { name: row.name, phone: row.phone, address: row.address }, receiver: parsed.data.receiver, originBranchId: String(row.branchId), destinationBranchId: parsed.data.destinationBranchId, serviceType: parsed.data.serviceType, packages: parsed.data.packages, actualWeightKg: parsed.data.actualWeightKg, volumetricWeightKg: parsed.data.volumetricWeightKg, parcelCategory: parsed.data.parcelCategory, bookingMode: 'counter_dropoff', declaredValuePaise: parsed.data.declaredValuePaise, paymentType: parsed.data.paymentType, customerId: parsed.data.customerId, codAmountPaise: parsed.data.codAmountPaise, internalNotes: parsed.data.internalNotes });
      if (!input.success) return Response.json({ error: { code: 'VALIDATION', message: 'Invalid shipment details', details: input.error.flatten() } }, { status: 422 });
      const locked = await PickupRequest.findOneAndUpdate({ _id: row._id, status: 'collected', shipmentId: { $exists: false } }, { $set: { status: 'converting' } }, { new: true });
      if (!locked) throw new AppError('CONCURRENT_UPDATE','Pickup is already being converted or has already been booked',409);
      try {
        const shipment = await createBooking(input.data, actor);
        const changed = await Shipment.updateOne({ _id: shipment._id, status: 'booked' }, { $set: { status: 'received_at_origin_branch' } });
        if (changed.modifiedCount !== 1) throw new AppError('BOOKING_CUSTODY_CONFLICT','Booked shipment could not be confirmed as collected',409);
        await ShipmentEvent.create({ shipmentId: shipment._id, awb: shipment.awb, oldStatus: 'booked', newStatus: 'received_at_origin_branch', branchId: row.branchId, actorId: actor.id, relatedId: row._id, correlationId: randomUUID(), notes: 'Collected from public pickup request', publicMessage: 'Collected and received at origin branch' });
        row.status = 'converted'; row.shipmentId = shipment._id; row.shipmentAwb = shipment.awb; await row.save();
        await AdminAuditLog.create({ actorId: actor.id, action: 'pickup_request.converted', entityType: 'PickupRequest', entityId: row._id, branchId: row.branchId, metadata: { shipmentId: shipment._id, awb: shipment.awb } });
        return Response.json({ ok: true, id: String(row._id), status: row.status, awb: shipment.awb }, { status: 201 });
      } catch (error) {
        await PickupRequest.updateOne({ _id: row._id, status: 'converting' }, { $set: { status: 'collected' } });
        throw error;
      }
    }
    if (parsed.data.action === 'assign') {
      if (!['super_admin','national_ops_manager','regional_manager','branch_manager','dispatcher'].includes(actor.role)) throw new AppError('FORBIDDEN','Only dispatchers and managers may assign pickup jobs',403);
      const scoped = ['super_admin','national_ops_manager'].includes(actor.role) || actor.branchIds.includes(parsed.data.branchId);
      if (!scoped) throw new AppError('SCOPE_DENIED','Pickup branch is outside your scope',403);
      const [branch, rider] = await Promise.all([Branch.findOne({ _id: parsed.data.branchId, active: true }), User.findOne({ _id: parsed.data.riderId, role: 'delivery_rider', active: true, branchIds: parsed.data.branchId })]);
      if (!branch || branch.city?.toLowerCase() !== row.city.toLowerCase()) throw new AppError('BRANCH_INVALID','Pickup must be assigned to an active branch serving the request city',422);
      if (!rider) throw new AppError('RIDER_INVALID','Active rider must be assigned to the pickup branch',422);
      if (!['new','contacted'].includes(row.status)) throw new AppError('INVALID_STATE','Only new or contacted requests can be assigned',409);
      row.status = 'assigned'; row.branchId = branch._id; row.assignedRiderId = rider._id; row.scheduledAt = new Date(parsed.data.scheduledAt);
      await row.save();
      await AdminAuditLog.create({ actorId: actor.id, action: 'pickup_request.assigned', entityType: 'PickupRequest', entityId: row._id, branchId: branch._id, metadata: { riderId: rider._id, scheduledAt: row.scheduledAt } });
      return Response.json({ ok: true, id: String(row._id), status: row.status });
    }
    if (parsed.data.action === 'collected') {
      if (actor.role !== 'delivery_rider' || String(row.assignedRiderId) !== actor.id) throw new AppError('FORBIDDEN','Only the assigned rider may confirm pickup collection',403);
      if (row.status !== 'assigned') throw new AppError('INVALID_STATE','Pickup request is not awaiting collection',409);
      row.status = 'collected'; row.collectedAt = new Date(); await row.save();
      await AdminAuditLog.create({ actorId: actor.id, action: 'pickup_request.collected', entityType: 'PickupRequest', entityId: row._id, branchId: row.branchId, reason: parsed.data.note });
      return Response.json({ ok: true, id: String(row._id), status: row.status });
    }
    if (actor.role === 'delivery_rider') throw new AppError('FORBIDDEN','Riders may only confirm assigned pickup collection',403);
    if (!['super_admin','national_ops_manager'].includes(actor.role)) {
      const scoped = row.branchId ? actor.branchIds.includes(String(row.branchId)) : Boolean(await Branch.exists({ _id: { $in: actor.branchIds }, city: row.city, active: true }));
      if (!scoped) throw new AppError('SCOPE_DENIED','Pickup request is outside your branch scope',403);
    }
    if (!['new','contacted'].includes(row.status)) throw new AppError('INVALID_STATE','Assigned, collected, converted or closed requests cannot be changed this way',409);
    row.status = parsed.data.action;
    await row.save();
    await AdminAuditLog.create({ actorId: actor.id, action: `pickup_request.${parsed.data.action}`, entityType: 'PickupRequest', entityId: row._id, branchId: row.branchId, reason: 'note' in parsed.data ? parsed.data.note : undefined });
    return Response.json({ ok: true, id: String(row._id), status: row.status });
  } catch (error) { return apiError(error); }
}
