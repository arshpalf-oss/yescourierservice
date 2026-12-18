import { manifestSealSchema } from "@/lib/validation/schemas";
import { apiMutation, apiRoute, parseBody, routeParams } from "@/lib/security/http";
import { sealManifest } from "@/lib/domain/manifests";

export const POST = apiRoute(async (request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const input = await parseBody(request, manifestSealSchema);
  const result = await sealManifest(id, input, actor, { deviceId: request.headers.get("x-device-id") ?? "unknown" });
  return apiMutation(result, 200, requestId);
});
