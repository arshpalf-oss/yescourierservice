import { pinCode } from "@/lib/validation/schemas";
import { connectDB } from "@/lib/db/connect";
import { apiJson, clientIp, publicApiRoute } from "@/lib/security/http";
import { checkPincodeServiceability } from "@/lib/domain/masters";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";

export const GET = publicApiRoute(async (request, { requestId }) => {
  await connectDB();
  const input = pinCode.parse(request.nextUrl.searchParams.get("pinCode") ?? "");
  await consumeRateLimit(`serviceability:${hashRateLimitKey(clientIp(request))}`, 60, 60);
  return apiJson(await checkPincodeServiceability(input), 200, requestId);
}, { originCheck: false });
