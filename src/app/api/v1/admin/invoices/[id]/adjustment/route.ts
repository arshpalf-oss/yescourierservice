import { invoiceAdjustmentSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { adjustInvoice } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, invoiceAdjustmentSchema);
  return apiJson({ invoice: await adjustInvoice(id, input.status, input.reason, actor) }, 200, requestId);
});
