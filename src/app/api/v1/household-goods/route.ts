import { adminListSchema, householdGoodsSchema } from "@/lib/validation/schemas";
import { apiCreation, apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { createHouseholdGoodsBooking, listHouseholdGoodsBookings } from "@/lib/domain/load-household";

export const GET = apiRoute(async (request, { actor, requestId }) => apiJson(await listHouseholdGoodsBookings(actor, adminListSchema.parse(Object.fromEntries(request.nextUrl.searchParams))), 200, requestId));
export const POST = apiRoute(async (request, { actor, requestId }) => apiCreation(await createHouseholdGoodsBooking(await parseBody(request, householdGoodsSchema), actor), requestId));
