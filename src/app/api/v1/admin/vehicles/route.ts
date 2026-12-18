import { z } from "zod";
import { objectId } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createVehicle } from "@/lib/domain/network";

const schema = z.object({ registrationNumber: z.string().trim().min(4).max(30), type: z.string().trim().min(2).max(50), capacityNote: z.string().trim().max(500).optional(), branchId: objectId }).strict();
export const POST = apiRoute(async (request, { actor, requestId }) => apiJson({ vehicle: await createVehicle(await parseBody(request, schema), actor) }, 201, requestId));
