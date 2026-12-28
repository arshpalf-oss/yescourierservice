import { adminListSchema, employeeSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createEmployee, listEmployees } from "@/lib/domain/masters";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listEmployees(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ success: true, record: await createEmployee(await parseBody(request, employeeSchema), actor) }, 201, requestId));
