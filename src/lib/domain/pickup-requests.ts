import type { ClientSession } from "mongoose";
import { Branch } from "@/models/core";
import { AdminAuditLog, PickupRequest, type IPickupRequest } from "@/models/admin";
import type { pickupRequestSchema, pickupRequestUpdateSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import type { ActorContext } from "@/types/domain";
import { withTransaction } from "@/lib/db/transaction";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { auditLog, notify } from "@/lib/security/audit";

export async function createPublicPickupRequest(input: z.infer<typeof pickupRequestSchema>, requestId: string, ip?: string, userAgent?: string) {
  return withTransaction(async (session) => {
    const capabilityFilter = { active: true, archivedAt: { $exists: false }, capabilities: "pickup_operations" };
    let branch = await Branch.findOne({ ...capabilityFilter, pinCode: input.pinCode }).session(session).lean();
    if (!branch) branch = await Branch.findOne({ ...capabilityFilter, city: input.city }).collation({ locale: "en", strength: 2 }).session(session).lean();
    const reference = await nextFormattedNumber(input.type === "pickup" ? "YCS-PICKUP" : "YCS-BIZ", "public-request", session);
    const [record] = await PickupRequest.create([{
      ...input, preferredDate: input.preferredDate ? new Date(`${input.preferredDate}T00:00:00+05:30`) : undefined,
      reference, status: "new", assignedBranch: branch?._id,
    }], { session });
    if (!record) throw new Error("Pickup request creation returned no record");
    await notify({
      branchId: branch ? String(branch._id) : undefined, type: "public.pickup_request", title: `${input.type === "pickup" ? "Pickup" : "Business enquiry"} ${reference}`,
      body: `A new ${input.type === "pickup" ? "pickup" : "business enquiry"} request ${reference} is ready for authorized triage.`,
      entityType: "PickupRequest", entityId: String(record._id), entityUrl: "/admin/pickup-requests", dedupeKey: `pickup:${String(record._id)}`,
    }, session);
    await AdminAuditLog.create([{
      actor: { name: "Public website", role: "public" }, branch: branch?._id, action: "public.pickup_request_created", entityType: "PickupRequest", entityId: String(record._id),
      newValue: { reference, type: input.type, city: input.city, state: input.state, pinCode: input.pinCode }, correlationId: requestId, ip, userAgent: userAgent?.slice(0, 500),
    }], { session });
    return {
      reference, status: record.status,
      message: input.type === "pickup" ? "Pickup request received. YCS will contact you to confirm serviceability and timing." : "Business enquiry received. Our team will contact you shortly.",
    };
  });
}

async function assertPickupAccess(actor: ActorContext, record: IPickupRequest, session: ClientSession) {
  const global = ["super_admin", "national_operations"].includes(actor.role);
  if (record.assignedBranch) {
    const branch = await Branch.findById(record.assignedBranch).session(session).lean();
    if (!branch) throw new NotFoundError("Assigned pickup branch");
    assertBranchAccess(actor, branch);
    return;
  }
  if (global && !actor.activeBranchId) return;
  const regionalFilter: Record<string, unknown> = global
    ? { _id: actor.activeBranchId, active: true, archivedAt: { $exists: false } }
    : { region: { $in: actor.regionIds }, active: true, archivedAt: { $exists: false }, ...(actor.activeBranchId ? { _id: actor.activeBranchId } : {}) };
  if (global || (actor.role === "regional_manager" && actor.regionIds.length)) {
    const branches = await Branch.find(regionalFilter).select("state").session(session).lean();
    if (branches.some((branch) => branch.state.toLowerCase() === record.state.toLowerCase())) return;
  }
  throw new ForbiddenError("This unassigned pickup request is outside your triage scope or active location filter");
}

const allowedTransitions: Record<string, string[]> = {
  new: ["new", "contacted", "scheduled", "cancelled"],
  contacted: ["contacted", "scheduled", "cancelled"],
  scheduled: ["scheduled", "cancelled"],
  completed: [], cancelled: [],
};

export async function updatePickupRequest(id: string, input: z.infer<typeof pickupRequestUpdateSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.pickupManage);
  return withTransaction(async (session) => {
    const record = await PickupRequest.findById(id).session(session);
    if (!record) throw new NotFoundError("Pickup request");
    await assertPickupAccess(actor, record, session);
    const nextStatus = input.status ?? record.status;
    if (!allowedTransitions[record.status]?.includes(nextStatus)) throw new ConflictError(`Cannot move pickup request from ${record.status} to ${nextStatus}`);
    if (["completed", "cancelled"].includes(record.status)) throw new ConflictError("Completed and cancelled pickup requests are read-only");
    let assignedBranch = record.assignedBranch;
    if (input.assignedBranchId !== undefined) {
      if (input.assignedBranchId === null) {
        if (!["super_admin", "national_operations", "regional_manager"].includes(actor.role)) throw new ForbiddenError("Branch staff cannot move a request into the unassigned queue");
        assignedBranch = undefined;
      } else {
        const branch = await Branch.findOne({ _id: input.assignedBranchId, active: true, archivedAt: { $exists: false }, capabilities: "pickup_operations" }).session(session).lean();
        if (!branch) throw new ValidationError("Select an active branch with pickup operations enabled");
        assertBranchAccess(actor, branch);
        assignedBranch = branch._id;
      }
    }
    if (nextStatus === "scheduled" && !assignedBranch) throw new ValidationError("Assign a pickup branch before scheduling");
    const oldValue = { status: record.status, assignedBranch: record.assignedBranch ? String(record.assignedBranch) : null, notes: record.notes };
    record.status = nextStatus as IPickupRequest["status"];
    record.assignedBranch = assignedBranch;
    if (input.notes !== undefined) record.notes = input.notes || undefined;
    await record.save({ session });
    await auditLog(actor, { action: "pickup_request.updated", entityType: "PickupRequest", entityId: id,
      oldValue, newValue: { status: record.status, assignedBranch: assignedBranch ? String(assignedBranch) : null, notes: record.notes },
      reason: input.reason, branchId: assignedBranch ? String(assignedBranch) : undefined }, session);
    return { reference: record.reference, status: record.status, assignedBranchId: assignedBranch ? String(assignedBranch) : null };
  });
}
