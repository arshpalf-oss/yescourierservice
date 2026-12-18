import { connectDB } from "@/lib/db/connect";
import { completeInitialSetup } from "@/lib/domain/initial-setup";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { apiJson, clientIp, parseBody, publicApiRoute } from "@/lib/security/http";
import { initialSetupSchema } from "@/lib/validation/schemas";

export const POST = publicApiRoute(async (request, { requestId }) => {
  await connectDB();
  const ip = clientIp(request);
  await consumeRateLimit(`initial-setup:${hashRateLimitKey(ip)}`, 5, 900);
  const input = await parseBody(request, initialSetupSchema);
  const user = await completeInitialSetup(input, {
    requestId,
    ip,
    userAgent: request.headers.get("user-agent") ?? undefined,
  });
  return apiJson({ user }, 201, requestId);
});
