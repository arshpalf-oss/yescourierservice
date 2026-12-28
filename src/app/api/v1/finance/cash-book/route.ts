import { adminListSchema, cashBookEntrySchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createCashBookEntry, listCashBookEntries } from "@/lib/domain/finance-extended";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listCashBookEntries(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createCashBookEntry(await parseBody(request, cashBookEntrySchema), actor), requestId));
