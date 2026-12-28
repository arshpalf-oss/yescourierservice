import { adminListSchema, ledgerEntrySchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createManualLedgerEntry, listLedgerEntries } from "@/lib/domain/finance-extended";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listLedgerEntries(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createManualLedgerEntry(await parseBody(request, ledgerEntrySchema), actor), requestId));
