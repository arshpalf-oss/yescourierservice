import { scanManifestSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody } from "@/lib/security/http";
import { scanManifestCode } from "@/lib/domain/scan-codes";

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, scanManifestSchema);
  const result = await scanManifestCode(input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown", userAgent: request.headers.get("user-agent") ?? undefined });
  return apiMutation(result, 200, requestId);
});
