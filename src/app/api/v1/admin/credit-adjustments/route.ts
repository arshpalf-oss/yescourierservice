import { creditAdjustmentSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { adjustCreditAccount } from "@/lib/domain/customers";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ result: await adjustCreditAccount(await parseBody(request, creditAdjustmentSchema), actor) }, 200, requestId));
