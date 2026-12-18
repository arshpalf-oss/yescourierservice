import { apiJson, apiRoute } from "@/lib/security/http";
import { dashboardData } from "@/lib/domain/reports";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson({ dashboard: await dashboardData(actor) }, 200, requestId));
