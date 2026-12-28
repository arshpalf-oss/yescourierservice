import { Branch, Customer, Route } from "@/models/core";
import { BagOrContainer, Manifest, ManifestItem, Shipment } from "@/models/operations";
import { Invoice, InvoiceItem } from "@/models/finance";
import type { ActorContext } from "@/types/domain";
import { canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { assertBranchAccess } from "@/lib/auth/scope";
import { ForbiddenError, NotFoundError } from "@/lib/domain/errors";
import { getShipmentForActor } from "@/lib/domain/shipment-query";
import { getSettings } from "@/lib/domain/settings";
import { PdfBuilder } from "@/lib/pdf/builder";
import { formatDate } from "@/lib/utils";

const money = (value: unknown) => `INR ${Number(value ?? 0).toFixed(2)}`;

export async function shipmentDocument(id: string, type: "receipt" | "label", actor: ActorContext) {
  const canViewFinance = canViewCustomerFinance(actor);
  if (!hasPermission(actor, PERMISSIONS.shipmentView) || !hasPermission(actor, PERMISSIONS.documentView)) throw new ForbiddenError("Document access is not authorized for this role");
  if (type === "receipt" && !canViewFinance) throw new ForbiddenError("Booking receipts contain financial snapshots and require an explicit finance permission");
  // Document generation needs the server-side snapshot, but the public shipment
  // DTO remains finance-gated. Only the explicitly authorized PDF fields below
  // are rendered; raw database documents are never returned to the browser.
  const result = await getShipmentForActor(id, actor, true);
  const detail = { shipment: result.shipment, origin: result.origin, destination: result.destination } as any;
  const shipment = detail.shipment;
  const settings = await getSettings();
  const pdf = await PdfBuilder.create(type === "label" ? "PARCEL LABEL" : "BOOKING RECEIPT", shipment.awbNumber);
  if (type === "label") {
    await pdf.qr(shipment.awbNumber, 118);
    pdf.heading("DELIVER TO");
    pdf.text(shipment.receiverSnapshot.name, { bold: true, size: 13 });
    pdf.text(`${shipment.receiverSnapshot.address}\n${shipment.receiverSnapshot.city}, ${shipment.receiverSnapshot.state} ${shipment.receiverSnapshot.pinCode}\nPhone: ${shipment.receiverSnapshot.mobile}`);
    pdf.line(); pdf.keyValue("Origin", `${detail.origin?.name} (${detail.origin?.code})`); pdf.keyValue("Destination", `${detail.destination?.name} (${detail.destination?.code})`);
    pdf.keyValue("Service", shipment.serviceType); pdf.keyValue("Packages", shipment.parcelDetails.packages); pdf.keyValue("Chargeable weight", `${shipment.chargeableWeight} kg`);
    if (canViewFinance && Number(shipment.paymentSnapshot.codAmount) > 0) pdf.keyValue("COD to collect", money(shipment.paymentSnapshot.codAmount));
    pdf.keyValue("AWB", shipment.awbNumber);
  } else {
    await pdf.qr(shipment.awbNumber, 96);
    pdf.heading("Booking"); pdf.keyValue("Booking date", formatDate(shipment.bookingDate, true)); pdf.keyValue("Status", shipment.currentStatus.replaceAll("_", " "));
    pdf.keyValue("Origin", `${detail.origin?.name} (${detail.origin?.code})`); pdf.keyValue("Destination", `${detail.destination?.name} (${detail.destination?.code})`);
    pdf.heading("Sender"); pdf.text(`${shipment.senderSnapshot.name}\n${shipment.senderSnapshot.address}\n${shipment.senderSnapshot.city}, ${shipment.senderSnapshot.state} ${shipment.senderSnapshot.pinCode}\n${shipment.senderSnapshot.mobile}`);
    pdf.heading("Receiver"); pdf.text(`${shipment.receiverSnapshot.name}\n${shipment.receiverSnapshot.address}\n${shipment.receiverSnapshot.city}, ${shipment.receiverSnapshot.state} ${shipment.receiverSnapshot.pinCode}\n${shipment.receiverSnapshot.mobile}`);
    pdf.heading("Parcel and charges"); pdf.keyValue("Category", shipment.parcelDetails.category); pdf.keyValue("Packages", shipment.parcelDetails.packages);
    pdf.keyValue("Actual / volumetric / chargeable", `${shipment.actualWeight} / ${shipment.volumetricWeight} / ${shipment.chargeableWeight} kg`);
    pdf.keyValue("Rate card", shipment.pricingSnapshot.rateCardCode); pdf.keyValue("Weight charge", money(shipment.pricingSnapshot.weightCharge));
    pdf.keyValue("Service + handling", money(Number(shipment.pricingSnapshot.serviceCharge ?? 0) + Number(shipment.pricingSnapshot.handlingSurcharge ?? 0)));
    pdf.keyValue("COD surcharge", money(shipment.pricingSnapshot.codSurcharge)); pdf.keyValue("Discount", money(shipment.pricingSnapshot.discount));
    if (shipment.pricingSnapshot.override) pdf.keyValue("Approved override", `${money(shipment.pricingSnapshot.override.amount)} — ${shipment.pricingSnapshot.override.reason}`);
    pdf.keyValue("Booking total", money(shipment.pricingSnapshot.total), ); pdf.keyValue("Payment type", shipment.paymentSnapshot.paymentType);
    pdf.keyValue("COD amount", money(shipment.paymentSnapshot.codAmount)); pdf.keyValue("Amount due", money(shipment.paymentSnapshot.amountDue));
    pdf.line(); pdf.text(`${settings.company.name} · ${settings.company.address}\nSupport: ${settings.company.supportPhone} · ${settings.company.email}\n${settings.legal.terms.slice(0, 700)}`, { size: 7, color: undefined });
  }
  return pdf.save();
}

export async function manifestDocument(id: string, actor: ActorContext) {
  if (!hasPermission(actor, PERMISSIONS.manifestView)) throw new ForbiddenError("Manifest document access is not authorized");
  const manifest = await Manifest.findById(id).lean(); if (!manifest) throw new NotFoundError("Manifest");
  const [origin, destination, route, items, bags] = await Promise.all([Branch.findById(manifest.origin).lean(), Branch.findById(manifest.destination).lean(), Route.findById(manifest.route).lean(), ManifestItem.find({ manifest: manifest._id }).limit(2000).lean(), BagOrContainer.find({ _id: { $in: manifest.bagIds } }).lean()]);
  if (!origin || !destination) throw new NotFoundError("Manifest location");
  try { assertBranchAccess(actor, origin); } catch { assertBranchAccess(actor, destination); }
  const shipmentIds = items.map((item) => item.shipment).filter(Boolean);
  const shipments = await Shipment.find({ _id: { $in: shipmentIds } }).select("awbNumber currentStatus receiverSnapshot.city").lean();
  const shipmentMap = new Map(shipments.map((shipment) => [String(shipment._id), shipment]));
  const pdf = await PdfBuilder.create("DISPATCH MANIFEST", manifest.manifestNumber);
  pdf.keyValue("Status", manifest.status); pdf.keyValue("Origin", `${origin.name} (${origin.code})`); pdf.keyValue("Destination", `${destination.name} (${destination.code})`);
  pdf.keyValue("Route", route?.code); pdf.keyValue("Created", formatDate(manifest.createdAt, true)); pdf.keyValue("Dispatch time", formatDate(manifest.dispatchTime, true)); pdf.keyValue("Receipt time", formatDate(manifest.receiptTime, true));
  if (manifest.driverSnapshot) pdf.keyValue("Driver", `${manifest.driverSnapshot.name} ${manifest.driverSnapshot.phone}`);
  pdf.keyValue("Expected / scanned parcels", `${manifest.expectedParcelCount} / ${manifest.actualScannedParcelCount}`);
  pdf.heading("Bags and containers");
  bags.forEach((bag) => pdf.keyValue(bag.code, `${bag.type} · ${bag.status} · ${bag.shipmentCount} parcels`));
  pdf.heading("Shipment reconciliation");
  items.filter((item) => item.shipment).forEach((item) => {
    const shipment = shipmentMap.get(String(item.shipment));
    pdf.keyValue(shipment?.awbNumber ?? item.awbNumber ?? String(item.shipment), `${item.status} · expected ${item.expected ? "yes" : "no"} · received ${item.received ? "yes" : "no"}${item.exceptionType ? ` · ${item.exceptionType}` : ""}`);
  });
  if (manifest.discrepancies.length) { pdf.heading("Discrepancies"); manifest.discrepancies.forEach((item) => pdf.text(`${item.type}: ${item.awbNumber} — ${item.notes}`, { size: 8 })); }
  pdf.heading("Status history"); manifest.statusHistory.forEach((item) => { const history = item as Record<string, any>; pdf.text(`${formatDate(history.at as Date, true)} · ${history.status} · ${history.actorName ?? "System"}${history.reason ? ` · ${history.reason}` : ""}`, { size: 8 }); });
  return pdf.save();
}

export async function invoiceDocument(id: string, actor: ActorContext) {
  const canViewFinance = canViewCustomerFinance(actor);
  if (!canViewFinance || (!hasPermission(actor, PERMISSIONS.invoiceManage) && !hasPermission(actor, PERMISSIONS.financeView)) || !hasPermission(actor, PERMISSIONS.documentView)) throw new ForbiddenError("Invoice document access requires invoice/finance and document permissions");
  const invoice = await Invoice.findById(id).lean(); if (!invoice) throw new NotFoundError("Invoice");
  const [customer, items, settings] = await Promise.all([Customer.findById(invoice.customer).lean(), InvoiceItem.find({ invoice: invoice._id }).lean(), getSettings()]);
  if (!customer) throw new NotFoundError("Customer");
  const branch = await Branch.findById(customer.homeBranch).lean();
  if (!branch) throw new NotFoundError("Customer home branch");
  assertBranchAccess(actor, branch);
  const pdf = await PdfBuilder.create("TAX INVOICE / BILL", invoice.invoiceNumber);
  pdf.keyValue("Status", invoice.status); pdf.keyValue("Issue date", formatDate(invoice.issueDate)); pdf.keyValue("Due date", formatDate(invoice.dueDate));
  pdf.heading("Billed by"); pdf.text(`${settings.company.name}\n${settings.company.address}\n${settings.invoicing.taxLabel}: ${settings.company.gstNumber || "Not configured"}`);
  pdf.heading("Billed to"); pdf.text(`${customer.name}${customer.company ? `\n${customer.company}` : ""}\n${customer.address}\n${customer.city}, ${customer.state} ${customer.pinCode}\n${customer.mobile}\n${settings.invoicing.taxLabel}: ${customer.gstNumber || "Not provided"}`);
  pdf.heading("Items");
  items.forEach((item, index) => { pdf.keyValue(`${index + 1}. ${item.description}`, `${item.quantity} × ${money(item.unitPrice)} + ${settings.invoicing.taxLabel} ${item.taxRate}% ${money(item.taxAmount)} = ${money(item.total)}`); });
  pdf.line(); pdf.keyValue("Subtotal", money(invoice.subtotal)); pdf.keyValue("Discount", money(invoice.discountTotal)); pdf.keyValue(settings.invoicing.taxLabel, money(invoice.taxTotal));
  pdf.keyValue("Invoice total", money(invoice.total), ); pdf.keyValue("Paid", money(invoice.amountPaid)); pdf.keyValue("Balance", money(invoice.balance));
  pdf.text(String(invoice.gstSnapshot.notes ?? settings.invoicing.invoiceNotes), { size: 8 });
  return pdf.save();
}
