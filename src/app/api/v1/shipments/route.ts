import { NextResponse } from "next/server";
import { shipmentListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { listShipments } from "@/lib/domain/shipments";
import { rowsToCsv } from "@/lib/csv";
import { canViewCustomerFinance } from "@/lib/permissions";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = shipmentListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const result = await listShipments(actor, input);
  if (input.format !== "csv") return apiJson(result, 200, requestId);
  const financial = actor.role !== "delivery_rider" && canViewCustomerFinance(actor);
  const columns = ["awbNumber", "bookingDate", "currentStatus", "serviceType", "origin", "currentBranch", "destination", "receiverName", "receiverCity", "receiverState", "receiverPinCode", "packages", "category", "chargeableWeight", "expectedDeliveryDate", ...(financial ? ["paymentType", "total", "codAmount", "amountDue"] : [])];
  const rows = result.shipments.map((shipment) => ({
    awbNumber: shipment.awbNumber, bookingDate: shipment.bookingDate, currentStatus: shipment.currentStatus, serviceType: shipment.serviceType,
    origin: shipment.originBranch?.code, currentBranch: shipment.currentBranch?.code, destination: shipment.destinationBranch?.code,
    receiverName: shipment.receiverSnapshot.name, receiverCity: shipment.receiverSnapshot.city, receiverState: shipment.receiverSnapshot.state, receiverPinCode: shipment.receiverSnapshot.pinCode,
    packages: shipment.parcelDetails.packages, category: shipment.parcelDetails.category, chargeableWeight: shipment.chargeableWeight, expectedDeliveryDate: shipment.expectedDeliveryDate,
    paymentType: shipment.paymentSnapshot?.paymentType, total: shipment.pricingSnapshot?.total, codAmount: shipment.paymentSnapshot?.codAmount, amountDue: shipment.paymentSnapshot?.amountDue,
  }));
  return new NextResponse(rowsToCsv(columns, rows), { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ycs-shipments-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "private, no-store", "x-request-id": requestId, "x-csv-truncated": String(Boolean(result.truncated)) } });
});
