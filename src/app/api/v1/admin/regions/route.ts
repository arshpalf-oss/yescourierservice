import { regionSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createRegion } from "@/lib/domain/network";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ region: await createRegion(await parseBody(request, regionSchema), actor) }, 201, requestId));
