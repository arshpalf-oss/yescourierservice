import { apiRoute, routeParams } from "@/lib/security/http";
import { shipmentDocument } from "@/lib/pdf/documents";
import { pdfResponse } from "@/lib/pdf/response";
import { ValidationError } from "@/lib/domain/errors";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id, type } = await routeParams<{ id: string; type: string }>(routeContext);
  if (type !== "receipt" && type !== "label") throw new ValidationError("Document type must be receipt or label");
  const pdf = await shipmentDocument(id, type, actor);
  return pdfResponse(pdf, `YCS-${type}-${id}.pdf`, requestId);
});
