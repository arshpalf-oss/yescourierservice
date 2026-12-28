import { apiRoute, routeParams } from "@/lib/security/http";
import { populatedDrsDocument } from "@/lib/pdf/drs";
import { pdfResponse } from "@/lib/pdf/response";
import { PERMISSIONS } from "@/lib/permissions";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const pdf = await populatedDrsDocument(id, actor);
  return pdfResponse(pdf, `YCS-DRS-${id}.pdf`, requestId);
}, { permission: PERMISSIONS.deliveryView });
