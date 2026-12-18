import { z } from "zod";
import { Branch } from "@/models/core";
import { connectDB } from "@/lib/db/connect";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { apiJson, clientIp, publicApiRoute } from "@/lib/security/http";

const querySchema = z.object({ city: z.string().trim().max(100).optional(), state: z.string().trim().max(100).optional(), pinCode: z.string().regex(/^\d{6}$/).optional() }).strict();

export const GET = publicApiRoute(async (request, { requestId }) => {
  await connectDB();
  await consumeRateLimit(`branches:${hashRateLimitKey(clientIp(request))}`, 60, 60);
  const query = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const branches = await Branch.find({ ...query, active: true, locationType: "branch", archivedAt: { $exists: false }, capabilities: { $in: ["booking_counter", "pickup_operations", "delivery_branch"] } })
    .select("name code address city state pinCode contactPhone contactEmail operatingHours capabilities").sort({ state: 1, city: 1, name: 1 }).limit(200).lean();
  return apiJson({ branches }, 200, requestId);
}, { originCheck: false });
