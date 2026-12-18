import type { ClientSession } from "mongoose";
import { ExceptionCase, type IExceptionCase } from "@/models/admin";
import { Branch, Region, User } from "@/models/core";
import { Manifest } from "@/models/operations";
import type { ActorContext } from "@/types/domain";
import { nextFormattedNumber } from "@/lib/domain/numbers";
import { auditLog } from "@/lib/security/audit";
import { withTransaction } from "@/lib/db/transaction";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/domain/errors";

export interface ExceptionInput {
  type: string; severity?: "low" | "medium" | "high" | "critical"; notes: string;
  branchId?: string; regionId?: string; shipmentId?: string; manifestId?: string; bagId?: string; awbNumber?: string; ownerId?: string;
}

async function create(input: ExceptionInput, actor: ActorContext, session?: ClientSession) {
  if (!input.branchId && !input.regionId) throw new ValidationError("An exception requires an authorizable branch or region");
  const caseNumber = await nextFormattedNumber("YCS-EX", "exception", session, new Date().getFullYear(), 8);
  const [record] = await ExceptionCase.create([{
    caseNumber, type: input.type, severity: input.severity ?? "medium", notes: input.notes.slice(0, 3000),
    branch: input.branchId, region: input.regionId, shipment: input.shipmentId, manifest: input.manifestId,
    bag: input.bagId, awbNumber: input.awbNumber, owner: input.ownerId, correlationId: actor.requestId,
  }], session ? { session } : undefined);
  if (!record) throw new Error("Exception creation returned no record");
  await auditLog(actor, { action: "exception.created", entityType: "ExceptionCase", entityId: String(record._id), newValue: { caseNumber, type: input.type, severity: input.severity ?? "medium" }, reason: input.notes.slice(0, 500), branchId: input.branchId }, session);
  return record;
}

export async function createException(input: ExceptionInput, actor: ActorContext, session?: ClientSession) {
  if (session) return create(input, actor, session);
  return withTransaction((transaction) => create(input, actor, transaction));
}

async function assertExceptionMutationAccess(actor: ActorContext, record: IExceptionCase, session: ClientSession) {
  if (!record.branch && !record.region) throw new ConflictError("Exception has no branch or region and cannot be mutated");
  if (record.branch) {
    const branch = await Branch.findById(record.branch).session(session).lean();
    if (!branch) throw new NotFoundError("Exception branch");
    assertBranchAccess(actor, branch);
    return;
  }
  const region = await Region.findOne({ _id: record.region, active: true, archivedAt: { $exists: false } }).session(session).lean();
  if (!region) throw new NotFoundError("Exception region");
  const allowed = ["super_admin", "national_operations"].includes(actor.role) ||
    (actor.role === "regional_manager" && actor.regionIds.includes(String(region._id)));
  if (!allowed) throw new ForbiddenError("This regional exception is outside your assigned regions");
}

async function assertExceptionOwner(ownerId: string, record: IExceptionCase, session: ClientSession) {
  const owner = await User.findOne({ _id: ownerId, active: true, archivedAt: { $exists: false }, role: { $nin: ["delivery_rider", "auditor"] } }).session(session).lean();
  if (!owner) throw new ValidationError("Select an active internal staff member as exception owner");
  if (["super_admin", "national_operations"].includes(owner.role)) return;
  let allowed = false;
  if (record.branch) {
    const branch = await Branch.findById(record.branch).session(session).lean();
    if (!branch) throw new NotFoundError("Exception branch");
    allowed = owner.branchIds.some((id) => String(id) === String(branch._id)) ||
      (owner.role === "regional_manager" && owner.regionIds.some((id) => String(id) === String(branch.region)));
  } else if (record.region) {
    allowed = owner.role === "regional_manager" && owner.regionIds.some((id) => String(id) === String(record.region));
  }
  if (!allowed) throw new ValidationError("The exception owner must have access to the case branch or region");
}

export async function resolveException(id: string, input: { status: "in_progress" | "resolved" | "closed"; resolutionAction: string; resolutionNotes: string; ownerId?: string }, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.exceptionManage);
  return withTransaction(async (session) => {
    const record = await ExceptionCase.findById(id).session(session);
    if (!record) throw new NotFoundError("Exception case");
    await assertExceptionMutationAccess(actor, record, session);
    if (["resolved", "closed"].includes(record.status)) throw new ConflictError("A resolved or closed exception cannot be edited; add a new case instead");
    if (record.status === "open" && input.status === "closed") throw new ValidationError("Move the case through investigation and resolution before closing it");
    if (input.status !== "in_progress" && (!input.resolutionAction.trim() || input.resolutionNotes.trim().length < 5)) {
      throw new ValidationError("Resolution action and notes are required");
    }
    if (input.ownerId) await assertExceptionOwner(input.ownerId, record, session);
    const oldValue = { status: record.status, owner: record.owner ? String(record.owner) : null };
    record.status = input.status;
    record.owner = input.ownerId ? input.ownerId as never : record.owner;
    record.resolutionAction = input.resolutionAction;
    record.resolutionNotes = input.resolutionNotes;
    if (input.status === "resolved" || input.status === "closed") {
      record.resolvedBy = actor.userId as never;
      record.resolvedAt = new Date();
    }
    await record.save({ session });
    if (record.manifest && ["resolved", "closed"].includes(record.status)) {
      const itemFilter: Record<string, unknown> = { "item.type": record.type, "item.notes": record.notes };
      if (record.awbNumber) itemFilter["item.awbNumber"] = record.awbNumber;
      await Manifest.updateOne({ _id: record.manifest }, {
        $set: { "discrepancies.$[item].resolved": true, "discrepancies.$[item].resolvedAt": record.resolvedAt, "discrepancies.$[item].resolvedBy": actor.userId },
      }, { arrayFilters: [itemFilter], session });
    }
    await auditLog(actor, { action: "exception.status_changed", entityType: "ExceptionCase", entityId: id, oldValue, newValue: { status: record.status, resolutionAction: input.resolutionAction }, reason: input.resolutionNotes, branchId: record.branch ? String(record.branch) : undefined }, session);
    return record;
  });
}

export type ExceptionRecord = IExceptionCase & { _id: unknown };
