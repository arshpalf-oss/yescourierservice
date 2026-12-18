import { z } from 'zod';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { connectDB } from '@/lib/db';
import { requireActor } from '@/lib/auth';
import { apiError, AppError } from '@/lib/errors';
import { AdminAuditLog, CreditAccount, CreditLedger, Customer } from '@/models';

export const runtime = 'nodejs';
const schema = z.object({ customerId: z.string().min(1), amountPaise: z.number().int().positive().max(100_000_000), reason: z.string().trim().min(5).max(500) });
export async function GET() {
  try {
    const actor = await requireActor(['super_admin', 'national_ops_manager', 'regional_manager', 'branch_manager', 'finance_billing_staff', 'read_only_auditor']);
    await connectDB();
    const customerScope = ['super_admin', 'national_ops_manager'].includes(actor.role) ? {} : { branchIds: { $in: actor.branchIds } };
    const customers = await Customer.find({ ...customerScope, type: 'credit_approved' }).select('name phone').lean().exec() as any[];
    const ids = customers.map(customer => customer._id);
    const accounts = await CreditAccount.find({ customerId: { $in: ids } }).lean().exec() as any[];
    const ledger = await CreditLedger.find({ customerId: { $in: ids } }).sort({ createdAt: -1 }).limit(100).lean().exec() as any[];
    return Response.json({ accounts: accounts.map(account => ({ customerId: String(account.customerId), customerName: customers.find(c => String(c._id) === String(account.customerId))?.name, limitPaise: account.limitPaise, outstandingPaise: account.outstandingPaise, status: account.status })), entries: ledger.map(entry => ({ id: String(entry._id), customerId: String(entry.customerId), kind: entry.kind, amountPaise: entry.amountPaise, balanceAfterPaise: entry.balanceAfterPaise, reason: entry.reason, createdAt: entry.createdAt })) });
  } catch (error) { return apiError(error); }
}
export async function POST(request: Request) {
  let session: mongoose.ClientSession | undefined;
  try {
    const actor = await requireActor(['super_admin', 'national_ops_manager', 'branch_manager', 'finance_billing_staff']);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: { code: 'VALIDATION', message: 'Customer, positive amount and reason are required', details: parsed.error.flatten() } }, { status: 422 });
    await connectDB(); session = await mongoose.startSession();
    let balance: number | undefined;
    await session.withTransaction(async () => {
      const customer = await Customer.findOne({ _id: parsed.data.customerId, active: true, type: 'credit_approved' }).session(session!).lean().exec() as any;
      if (!customer) throw new AppError('CUSTOMER_INVALID', 'Approved credit customer not found', 404);
      if (!['super_admin', 'national_ops_manager'].includes(actor.role) && !(customer.branchIds || []).some((id: any) => actor.branchIds.includes(String(id)))) throw new AppError('SCOPE_DENIED', 'Customer is outside your branch scope', 403);
      const account = await CreditAccount.findOne({ customerId: customer._id, status: 'active' }).session(session!).exec() as any;
      if (!account) throw new AppError('CREDIT_ACCOUNT_MISSING', 'Active credit account not found', 404);
      if (account.outstandingPaise < parsed.data.amountPaise) throw new AppError('PAYMENT_EXCEEDS_BALANCE', 'Payment cannot exceed outstanding balance', 409);
      const updated = await CreditAccount.updateOne({ _id: account._id, status: 'active', outstandingPaise: account.outstandingPaise }, { $inc: { outstandingPaise: -parsed.data.amountPaise } }).session(session!);
      if (updated.modifiedCount !== 1) throw new AppError('CREDIT_CONCURRENT_UPDATE', 'Credit account changed; retry settlement', 409);
      balance = account.outstandingPaise - parsed.data.amountPaise;
      const correlationId = randomUUID();
      await CreditLedger.create([{ customerId: customer._id, accountId: account._id, kind: 'payment_credit', amountPaise: parsed.data.amountPaise, balanceAfterPaise: balance, reason: parsed.data.reason, actorId: actor.id, correlationId }], { session });
      await AdminAuditLog.create([{ actorId: actor.id, action: 'credit.payment_recorded', entityType: 'CreditAccount', entityId: account._id, reason: parsed.data.reason, metadata: { amountPaise: parsed.data.amountPaise, balanceAfterPaise: balance, correlationId } }], { session });
    });
    return Response.json({ ok: true, balanceAfterPaise: balance }, { status: 201 });
  } catch (error) { return apiError(error); }
  finally { await session?.endSession(); }
}
