import { apiRoute, routeParams } from "@/lib/security/http";
import { invoiceDocument } from "@/lib/pdf/documents";
import { pdfResponse } from "@/lib/pdf/response";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return pdfResponse(await invoiceDocument(id, actor), `YCS-invoice-${id}.pdf`, requestId);
});
