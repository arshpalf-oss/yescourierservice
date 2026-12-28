import type { z } from "zod";
import type { drsBlankSchema } from "@/lib/validation/schemas";
import type { ActorContext } from "@/types/domain";
import { assertPermission, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { branchForMutation } from "@/lib/domain/masters";
import { getDeliveryRun } from "@/lib/domain/operations-query";
import { PdfBuilder } from "@/lib/pdf/builder";
import { formatDate, titleCase } from "@/lib/utils";

const headers = ["#", "AWB", "Receiver / delivery address", "Pcs", "Collection", "Outcome / status", "Receiver sign", "Remarks"];
const widths = [24, 82, 138, 34, 58, 62, 65, 48];
const money = (value: number) => `INR ${value.toFixed(2)}`;

export async function blankDrsDocument(input: z.infer<typeof drsBlankSchema>, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.deliveryView);
  const branch = await branchForMutation(actor, input.branchId);
  const date = input.date ? new Date(`${input.date}T00:00:00+05:30`) : new Date();
  const pdf = await PdfBuilder.create("BLANK DELIVERY RUN SHEET", `${branch.code}-${input.date ?? "undated"}`);
  pdf.keyValue("Branch", `${branch.name} (${branch.code}) · ${branch.city}, ${branch.state}`);
  pdf.keyValue("Delivery date", formatDate(date)); pdf.keyValue("DRS number", "________________________________");
  pdf.keyValue("Rider name / mobile", "________________________________");
  pdf.keyValue("Vehicle / route", "________________________________");
  pdf.keyValue("Blank rows", input.rows);
  pdf.space(4);
  const rows = Array.from({ length: input.rows }, (_, index) => [String(index + 1), "", "", "", "", "", "", ""]);
  pdf.table(headers, rows, widths);
  pdf.heading("Run reconciliation");
  pdf.keyValue("Assigned / delivered / failed / returned", "________ / ________ / ________ / ________");
  pdf.keyValue("Cash / COD reconciled", "INR ____________");
  pdf.keyValue("Rider signature / time", "________________________________");
  pdf.keyValue("Branch checker / time", "________________________________");
  pdf.text("This is a blank printable stationery sheet. It does not create or modify a delivery run. Record outcomes in YCS through the authorized workflow.", { size: 8 });
  return pdf.save();
}

export async function populatedDrsDocument(id: string, actor: ActorContext) {
  assertPermission(actor, PERMISSIONS.deliveryView);
  const detail = await getDeliveryRun(id, actor);
  const { run, items } = detail;
  // getDeliveryRun has already enforced the rider's explicit run assignment.
  // Do not use the active-location preference as a substitute for that check.
  const assignedRider = actor.role === "delivery_rider" && run.rider._id === actor.userId;
  const canViewCollections = hasPermission(actor, PERMISSIONS.financeView) || hasPermission(actor, PERMISSIONS.reportsFinancial) || assignedRider;
  const pdf = await PdfBuilder.create("DELIVERY RUN SHEET", run.runNumber);
  pdf.keyValue("Branch", `${run.branch.name} (${run.branch.code}) · ${run.branch.city}`);
  pdf.keyValue("Delivery date", formatDate(run.date)); pdf.keyValue("Status", titleCase(run.status));
  pdf.keyValue("Rider", `${run.rider.name}${run.rider.phone ? ` · ${run.rider.phone}` : ""}`);
  pdf.keyValue("Vehicle", run.vehicle ? `${run.vehicle.registrationNumber}${run.vehicle.type ? ` · ${run.vehicle.type}` : ""}` : "Not assigned");
  pdf.keyValue("Handover / completion", `${titleCase(run.handoverStatus)} / ${titleCase(run.completionStatus)}`);
  const packages = items.reduce((sum, item) => sum + Number(item.shipment?.parcelDetails.packages ?? 0), 0);
  const delivered = items.filter((item) => item.status === "delivered").length;
  const failed = items.filter((item) => item.status === "failed").length;
  const returned = items.filter((item) => item.status === "returned").length;
  pdf.keyValue("Items / packages", `${items.length} / ${packages}`);
  pdf.keyValue("Delivered / failed / returned", `${delivered} / ${failed} / ${returned}`);
  if (canViewCollections) pdf.keyValue("Collection due on listed items", money(items.reduce((sum, item) => sum + Number(item.shipment?.payment?.collectionDue ?? 0), 0)));
  else pdf.keyValue("Collection values", "Restricted by finance permission");
  if (detail.itemTotal > items.length) pdf.text(`Only the first ${items.length} of ${detail.itemTotal} items fit this export. Use the authorized run screen for the remainder.`, { bold: true });
  pdf.space(4);
  const rows = items.map((item, index) => {
    const shipment = item.shipment;
    const receiver = shipment ? `${shipment.receiverSnapshot.name}\n${shipment.receiverSnapshot.address}\n${shipment.receiverSnapshot.city}, ${shipment.receiverSnapshot.state} ${shipment.receiverSnapshot.pinCode}\n${shipment.receiverSnapshot.mobile}` : "Shipment snapshot unavailable";
    return [String(index + 1), item.awbNumber, receiver, String(shipment?.parcelDetails.packages ?? "—"),
      canViewCollections && shipment ? (Number(shipment.payment?.collectionDue ?? 0) > 0 ? money(Number(shipment.payment?.collectionDue ?? 0)) : "—") : canViewCollections ? "—" : "Restricted",
      `${titleCase(item.status)}\n${titleCase(shipment?.currentStatus ?? "unavailable")}`, "", [item.notes, shipment?.parcelDetails.specialInstructions].filter(Boolean).join("\n")];
  });
  pdf.table(headers, rows, widths);
  pdf.heading("Reconciliation and signatures");
  pdf.keyValue("Rider signature / time", "________________________________");
  pdf.keyValue("Branch checker / time", "________________________________");
  pdf.text("Generated from the current authorized delivery-run records. Any handwritten outcome must still be entered and reconciled through YCS; this PDF is not proof of delivery by itself.", { size: 8 });
  return pdf.save();
}
