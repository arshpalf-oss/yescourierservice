import { adminListSchema, loadIntimationSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createLoadIntimation, listLoadIntimations } from "@/lib/domain/load-household";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listLoadIntimations(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createLoadIntimation(await parseBody(request, loadIntimationSchema), actor), requestId));
