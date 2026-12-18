import { clearSessionCookie, getSessionUser, actorFromUser } from "@/lib/auth/session";
import { apiJson, publicApiRoute } from "@/lib/security/http";
import { auditLog } from "@/lib/security/audit";

export const POST = publicApiRoute(async (request, { requestId }) => {
  const user = await getSessionUser();
  if (user) {
    const actor = await actorFromUser(user, requestId);
    await auditLog(actor, { action: "auth.logout", entityType: "User", entityId: actor.userId });
  }
  await clearSessionCookie();
  return apiJson({ success: true }, 200, requestId);
});
