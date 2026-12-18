import { roleUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { updateRole } from "@/lib/domain/access-admin";

export const PATCH = apiRoute(async (request, { actor, requestId }) => apiJson({ role: await updateRole(await parseBody(request, roleUpdateSchema), actor) }, 200, requestId));
