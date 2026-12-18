import { collectionSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { recordCollection } from "@/lib/domain/finance";

export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ collection: await recordCollection(await parseBody(request, collectionSchema), actor) }, 200, requestId));
