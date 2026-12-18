import { scanBagSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody } from "@/lib/security/http";
import { scanBagCode } from "@/lib/domain/scan-codes";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, scanBagSchema);
  const result = await scanBagCode(input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown", userAgent: request.headers.get("user-agent") ?? undefined });
  return apiMutation(result, 200, requestId);
});
