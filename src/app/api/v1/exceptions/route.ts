import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { requireActor } from '@/lib/auth';
import { apiError, AppError } from '@/lib/errors';
import { AdminAuditLog, ExceptionCase } from '@/models';
export const runtime = 'nodejs';
const schema = z.object({ id: z.string().min(1), status: z.enum(['investigating','resolved']), resolution: z.string().trim().min(5).max(1000) });
export async function GET() {
  try {
    const actor = await requireActor(['super_admin','national_ops_manager','regional_manager','branch_manager','hub_manager','dispatcher','sorting_hub_staff','read_only_auditor']);
    await connectDB();
    const filter: any = { status: { $ne: 'resolved' } };
    if (!['super_admin','national_ops_manager'].includes(actor.role)) filter.branchId = { $in: actor.branchIds };
    const rows = await ExceptionCase.find(filter).sort({ createdAt: -1 }).limit(300).lean().exec() as any[];
    return Response.json({ exceptions: rows.map(row => ({ id: String(row._id), kind: row.kind, shipmentId: row.shipmentId ? String(row.shipmentId) : '', manifestId: row.manifestId ? String(row.manifestId) : '', branchId: row.branchId ? String(row.branchId) : '', status: row.status, details: row.details || {}, createdAt: row.createdAt })) });
  } catch (error) { return apiError(error); }
}
export async function PATCH(request: Request) {
  try {
    const actor = await requireActor(['super_admin','national_ops_manager','regional_manager','branch_manager','hub_manager']);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: { code: 'VALIDATION', message: 'Exception status and resolution reason are required', details: parsed.error.flatten() } }, { status: 422 });
    await connectDB();
    const item = await ExceptionCase.findById(parsed.data.id);
    if (!item) throw new AppError('NOT_FOUND', 'Exception not found', 404);
    if (!['super_admin','national_ops_manager'].includes(actor.role) && (!item.branchId || !actor.branchIds.includes(String(item.branchId)))) throw new AppError('SCOPE_DENIED', 'Exception is outside your branch scope', 403);
    if (item.status === 'resolved') throw new AppError('ALREADY_RESOLVED', 'Resolved exceptions are immutable', 409);
    item.status = parsed.data.status;
    if (parsed.data.status === 'resolved') { item.resolution = parsed.data.resolution; item.resolvedBy = actor.id; item.resolvedAt = new Date(); }
    await item.save();
    await AdminAuditLog.create({ actorId: actor.id, action: `exception.${parsed.data.status}`, entityType: 'ExceptionCase', entityId: item._id, branchId: item.branchId, reason: parsed.data.resolution, metadata: { kind: item.kind, shipmentId: item.shipmentId, manifestId: item.manifestId } });
    return Response.json({ id: String(item._id), status: item.status });
  } catch (error) { return apiError(error); }
}
