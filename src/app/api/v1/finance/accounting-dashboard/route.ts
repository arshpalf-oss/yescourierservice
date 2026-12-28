import { apiJson, apiRoute } from "@/lib/security/http";
import { accountingDashboardData } from "@/lib/domain/finance-extended";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson(await accountingDashboardData(actor), 200, requestId));
