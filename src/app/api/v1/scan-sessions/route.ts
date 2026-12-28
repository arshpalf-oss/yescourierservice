import { adminListSchema, scanSessionCreateSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { deviceContext } from "@/lib/security/device";
import { createScanSession, listScanSessions } from "@/lib/domain/scan-sessions";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listScanSessions(actor, input), 200, requestId);
});

export const POST = apiRoute(async (request, { actor, requestId }) => {
  const input = await parseBody(request, scanSessionCreateSchema);
  return apiCreation(await createScanSession(input, actor, deviceContext(request)), requestId, "session");
});
