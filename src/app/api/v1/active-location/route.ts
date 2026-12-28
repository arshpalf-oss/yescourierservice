import { activeLocationSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { activeLocationData, validateActiveLocation } from "@/lib/domain/active-location";
import { setActiveBranchCookie } from "@/lib/auth/session";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson(await activeLocationData(actor), 200, requestId));

export const PUT = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, activeLocationSchema);
  const activeBranch = await validateActiveLocation(actor, input.branchId);
  await setActiveBranchCookie(input.branchId ?? undefined);
  return apiJson({ success: true, activeBranch, scopeLabel: activeBranch ? `${activeBranch.name} (${activeBranch.code})` : "All authorized locations" }, 200, requestId);
}, { personalState: true });
