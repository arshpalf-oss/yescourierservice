import { appVersionQuerySchema } from "@/lib/validation/schemas";
import { apiJson, clientIp, publicApiRoute } from "@/lib/security/http";
import { checkAppVersion } from "@/lib/domain/app-releases";
import { connectDB } from "@/lib/db/connect";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";

export const GET = publicApiRoute(async (request, { requestId }) => {
  await connectDB();
  const input = appVersionQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  await consumeRateLimit(`app-version:${hashRateLimitKey(clientIp(request))}`, 120, 60);
  return apiJson({ success: true, data: await checkAppVersion(input) }, 200, requestId);
}, { originCheck: false });
