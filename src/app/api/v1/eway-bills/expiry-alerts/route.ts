import { apiJson, apiRoute } from "@/lib/security/http";
import { runEWayBillExpiryAlerts } from "@/lib/domain/consent-eway";

export const POST = apiRoute(async (_request, { actor, requestId }) => apiJson({ success: true, ...(await runEWayBillExpiryAlerts(actor)) }, 200, requestId));
