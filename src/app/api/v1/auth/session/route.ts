import { apiJson, apiRoute } from "@/lib/security/http";
import { SESSION_DURATION_SECONDS } from "@/lib/auth/session";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson({
  user: { id: actor.userId, name: actor.name, email: actor.email, role: actor.role, branchIds: actor.branchIds, regionIds: actor.regionIds, permissions: actor.permissions },
  sessionDurationSeconds: SESSION_DURATION_SECONDS,
}, 200, requestId));
