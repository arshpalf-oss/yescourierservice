import { adminListSchema, pincodeServiceabilitySchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createPincodeServiceability, listPincodeServiceability } from "@/lib/domain/masters";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listPincodeServiceability(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ success: true, record: await createPincodeServiceability(await parseBody(request, pincodeServiceabilitySchema), actor) }, 201, requestId));
