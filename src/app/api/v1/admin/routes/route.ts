import { routeSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createRoute } from "@/lib/domain/network";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ route: await createRoute(await parseBody(request, routeSchema), actor) }, 201, requestId));
