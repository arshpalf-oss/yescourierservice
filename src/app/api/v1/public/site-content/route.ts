import { getSettings } from "@/lib/domain/settings";
import { apiJson, publicApiRoute } from "@/lib/security/http";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { clientIp } from "@/lib/security/http";

export const GET = publicApiRoute(async (request, { requestId }) => {
  await consumeRateLimit(`content:${hashRateLimitKey(clientIp(request))}`, 120, 60);
  const settings = await getSettings();
  return apiJson({ content: { company: settings.company, website: settings.website, legal: settings.legal } }, 200, requestId);
}, { originCheck: false });
