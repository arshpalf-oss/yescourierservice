import { connectDB } from "@/lib/db/connect";
import { pickupRequestSchema } from "@/lib/validation/schemas";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { apiJson, clientIp, parseBody, publicApiRoute } from "@/lib/security/http";
import { createPublicPickupRequest } from "@/lib/domain/pickup-requests";

export const POST = publicApiRoute(async (request, { requestId }) => {
  await connectDB();
  const ip = clientIp(request);
  await consumeRateLimit(`public-request:${hashRateLimitKey(ip)}`, 5, 900);
  const input = await parseBody(request, pickupRequestSchema);
  const result = await createPublicPickupRequest(input, requestId, ip, request.headers.get("user-agent") ?? undefined);
  return apiJson(result, 201, requestId);
});
