import { userCreateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createUser } from "@/lib/domain/access-admin";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ user: await createUser(await parseBody(request, userCreateSchema), actor) }, 201, requestId));
