import { invoicePaymentSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { recordInvoicePayment } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, invoicePaymentSchema);
  if (input.invoiceId !== id) return apiJson({ error: { code: "VALIDATION_ERROR", message: "Invoice ID in body and URL must match" } }, 422, requestId);
  return apiJson({ result: await recordInvoicePayment(input, actor) }, 200, requestId);
});
