import { z } from "zod";
import { Shipment, ShipmentEvent } from "@/models/operations";
import { Branch } from "@/models/core";
import { connectDB } from "@/lib/db/connect";
import { consumeRateLimit, hashRateLimitKey } from "@/lib/security/rate-limit";
import { apiJson, clientIp, publicApiRoute, routeParams } from "@/lib/security/http";
import { NotFoundError } from "@/lib/domain/errors";
import { toPublicTracking } from "@/lib/domain/public-tracking";

const awbSchema = z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9-]+$/).transform((value) => value.toUpperCase());

export const GET = publicApiRoute(async (request, { requestId, routeContext }) => {
  await connectDB();
  const ip = clientIp(request);
  await consumeRateLimit(`track-ip:${hashRateLimitKey(ip)}`, 30, 60);
  const { awb } = await routeParams<{ awb: string }>(routeContext);
  const awbNumber = awbSchema.parse(awb);
  await consumeRateLimit(`track-awb:${hashRateLimitKey(awbNumber)}`, 60, 60);
  const shipment = await Shipment.findOne({ awbNumber }).lean();
  if (!shipment) throw new NotFoundError("Shipment");
  const [events, currentBranch, destinationBranch] = await Promise.all([
    ShipmentEvent.find({ shipment: shipment._id, publicSafe: true }).sort({ createdAt: 1 }).limit(250).lean(),
    Branch.findById(shipment.currentBranch).select("city").lean(),
    Branch.findById(shipment.destinationBranch).select("city").lean(),
  ]);
  const tracking = toPublicTracking({
    awbNumber: shipment.awbNumber, currentStatus: shipment.currentStatus as never, bookingDate: shipment.bookingDate, updatedAt: shipment.updatedAt,
    expectedDeliveryDate: shipment.expectedDeliveryDate, currentCity: currentBranch?.city, destinationCity: destinationBranch?.city,
  }, events.map((event) => ({ toStatus: event.toStatus as never, publicSafe: event.publicSafe, createdAt: event.createdAt, locationCity: event.locationCity })));
  return apiJson({ tracking }, 200, requestId);
}, { originCheck: false });
