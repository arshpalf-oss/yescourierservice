import { pinCode } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { searchServiceabilityForActor } from "@/lib/domain/masters";
import { PERMISSIONS } from "@/lib/permissions";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = pinCode.parse(request.nextUrl.searchParams.get("pinCode") ?? "");
  return apiJson(await searchServiceabilityForActor(input, actor), 200, requestId);
}, { permission: PERMISSIONS.dashboard });
