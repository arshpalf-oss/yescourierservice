import { customerSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createCustomer, listCustomers } from "@/lib/domain/customers";
import { customerProjection } from "@/lib/domain/customer-projection";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson({ customers: await listCustomers(actor) }, 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ customer: customerProjection(await createCustomer(await parseBody(request, customerSchema), actor), actor) }, 201, requestId));
