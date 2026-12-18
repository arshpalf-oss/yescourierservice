import { invoiceCreateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createInvoice } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ invoice: await createInvoice(await parseBody(request, invoiceCreateSchema), actor) }, 201, requestId));
