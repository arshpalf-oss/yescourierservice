import { branchSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createBranch } from "@/lib/domain/network";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ branch: await createBranch(await parseBody(request, branchSchema), actor) }, 201, requestId));
