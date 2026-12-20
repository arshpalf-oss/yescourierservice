import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db/connect";
import { User } from "@/models/core";
import { loginSchema } from "@/lib/validation/schemas";
import { actorFromUser, assertSessionSecretConfigured, createSessionToken, setSessionCookie } from "@/lib/auth/session";
import { auditLog } from "@/lib/security/audit";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { apiJson, clientIp, parseBody, publicApiRoute } from "@/lib/security/http";
import { UnauthorizedError } from "@/lib/domain/errors";

export const POST = publicApiRoute(async (request, { requestId }) => {
  assertSessionSecretConfigured();
  await connectDB();
  const input = await parseBody(request, loginSchema);
  const ip = clientIp(request);
  await consumeRateLimit(`login-ip:${hashRateLimitKey(ip)}`, 20, 900);
  await consumeRateLimit(`login-account:${hashRateLimitKey(input.email)}`, 5, 900);
  const user = await User.findOne({ email: input.email }).select("+passwordHash +tokenVersion");
  const valid = user?.active && await bcrypt.compare(input.password, user.passwordHash);
  if (!user || !valid) throw new UnauthorizedError("Invalid email or password");
  user.lastLoginAt = new Date();
  await user.save();
  const actor = await actorFromUser(user, requestId);
  const token = await createSessionToken(user);
  await setSessionCookie(token);
  await auditLog(actor, { action: "auth.login", entityType: "User", entityId: actor.userId, newValue: { lastLoginAt: user.lastLoginAt }, ip, userAgent: request.headers.get("user-agent") ?? undefined });
  return apiJson({ user: { id: actor.userId, name: actor.name, email: actor.email, role: actor.role, branchIds: actor.branchIds, regionIds: actor.regionIds, permissions: actor.permissions } }, 200, requestId);
});
