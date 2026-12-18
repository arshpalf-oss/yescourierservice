import { apiRoute, routeParams } from "@/lib/security/http";
import { manifestDocument } from "@/lib/pdf/documents";
import { pdfResponse } from "@/lib/pdf/response";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  return pdfResponse(await manifestDocument(id, actor), `YCS-manifest-${id}.pdf`, requestId);
});
