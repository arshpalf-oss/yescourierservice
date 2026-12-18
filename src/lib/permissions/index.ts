import type { ActorContext, Role } from "@/types/domain";
import { ForbiddenError } from "@/lib/domain/errors";

export const PERMISSIONS = {
  dashboard: "dashboard.view",
  bookingQuote: "booking.quote",
  bookingCreate: "booking.create",
  bookingCancel: "booking.cancel",
  priceOverride: "booking.override_price",
  shipmentView: "shipment.view",
  shipmentUpdate: "shipment.update",
  shipmentOverride: "shipment.override",
  returnManage: "return.manage",
  scanShipment: "scan.shipment",
  scanBag: "scan.bag",
  scanManifest: "scan.manifest",
  bagView: "bag.view",
  bagManage: "bag.manage",
  manifestView: "manifest.view",
  manifestManage: "manifest.manage",
  manifestLoose: "manifest.loose",
  manifestDispatch: "manifest.dispatch",
  manifestReceive: "manifest.receive",
  manifestReconcile: "manifest.reconcile",
  manifestOverride: "manifest.override",
  deliveryView: "delivery.view",
  deliveryManage: "delivery.run.manage",
  deliveryHandover: "delivery.handover",
  riderDelivery: "rider.delivery",
  customerView: "customer.view",
  customerManage: "customer.manage",
  creditManage: "credit.manage",
  rateCardManage: "rate_card.manage",
  financeView: "finance.view",
  financeManage: "finance.manage",
  invoiceManage: "invoice.manage",
  networkView: "network.view",
  networkManage: "network.manage",
  userManage: "user.manage",
  roleManage: "role.manage",
  settingsManage: "settings.manage",
  contentManage: "content.manage",
  reportsView: "reports.view",
  reportsFinancial: "reports.financial",
  auditView: "audit.view",
  exceptionView: "exception.view",
  exceptionManage: "exception.manage",
  pickupManage: "pickup.manage",
} as const;

const operational = [
  PERMISSIONS.dashboard, PERMISSIONS.bookingQuote, PERMISSIONS.bookingCreate, PERMISSIONS.bookingCancel,
  PERMISSIONS.shipmentView, PERMISSIONS.shipmentUpdate, PERMISSIONS.scanShipment, PERMISSIONS.scanBag, PERMISSIONS.scanManifest,
  PERMISSIONS.bagView, PERMISSIONS.bagManage, PERMISSIONS.manifestView, PERMISSIONS.manifestManage,
  PERMISSIONS.manifestDispatch, PERMISSIONS.manifestReceive, PERMISSIONS.manifestReconcile,
  PERMISSIONS.deliveryView, PERMISSIONS.deliveryManage, PERMISSIONS.deliveryHandover,
  PERMISSIONS.customerView, PERMISSIONS.exceptionView, PERMISSIONS.exceptionManage, PERMISSIONS.reportsView,
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, string[]> = {
  super_admin: ["*"],
  national_operations: [...operational, PERMISSIONS.priceOverride, PERMISSIONS.shipmentOverride, PERMISSIONS.returnManage, PERMISSIONS.manifestLoose, PERMISSIONS.manifestOverride, PERMISSIONS.networkView, PERMISSIONS.reportsFinancial, PERMISSIONS.financeView, PERMISSIONS.customerManage, PERMISSIONS.creditManage, PERMISSIONS.auditView, PERMISSIONS.pickupManage],
  regional_manager: [...operational, PERMISSIONS.priceOverride, PERMISSIONS.returnManage, PERMISSIONS.manifestLoose, PERMISSIONS.manifestOverride, PERMISSIONS.networkView, PERMISSIONS.customerManage, PERMISSIONS.auditView, PERMISSIONS.pickupManage],
  branch_manager: [...operational, PERMISSIONS.priceOverride, PERMISSIONS.returnManage, PERMISSIONS.manifestLoose, PERMISSIONS.manifestOverride, PERMISSIONS.networkView, PERMISSIONS.financeView, PERMISSIONS.customerManage, PERMISSIONS.pickupManage],
  hub_manager: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.shipmentUpdate, PERMISSIONS.scanShipment, PERMISSIONS.scanBag, PERMISSIONS.scanManifest, PERMISSIONS.bagView, PERMISSIONS.bagManage, PERMISSIONS.manifestView, PERMISSIONS.manifestManage, PERMISSIONS.manifestLoose, PERMISSIONS.manifestDispatch, PERMISSIONS.manifestReceive, PERMISSIONS.manifestReconcile, PERMISSIONS.manifestOverride, PERMISSIONS.returnManage, PERMISSIONS.deliveryView, PERMISSIONS.exceptionView, PERMISSIONS.exceptionManage, PERMISSIONS.reportsView, PERMISSIONS.networkView],
  booking_staff: [PERMISSIONS.dashboard, PERMISSIONS.bookingQuote, PERMISSIONS.bookingCreate, PERMISSIONS.bookingCancel, PERMISSIONS.shipmentView, PERMISSIONS.scanShipment, PERMISSIONS.customerView, PERMISSIONS.networkView, PERMISSIONS.pickupManage],
  hub_staff: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.shipmentUpdate, PERMISSIONS.scanShipment, PERMISSIONS.scanBag, PERMISSIONS.scanManifest, PERMISSIONS.bagView, PERMISSIONS.bagManage, PERMISSIONS.manifestView, PERMISSIONS.manifestManage, PERMISSIONS.manifestDispatch, PERMISSIONS.manifestReceive, PERMISSIONS.manifestReconcile, PERMISSIONS.exceptionView, PERMISSIONS.exceptionManage, PERMISSIONS.networkView],
  dispatcher: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.scanShipment, PERMISSIONS.scanManifest, PERMISSIONS.manifestView, PERMISSIONS.deliveryView, PERMISSIONS.deliveryManage, PERMISSIONS.deliveryHandover, PERMISSIONS.customerView, PERMISSIONS.exceptionView, PERMISSIONS.networkView],
  delivery_rider: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.deliveryView, PERMISSIONS.riderDelivery, PERMISSIONS.scanShipment],
  customer_support: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.customerView, PERMISSIONS.exceptionView, PERMISSIONS.exceptionManage, PERMISSIONS.returnManage, PERMISSIONS.pickupManage, PERMISSIONS.reportsView, PERMISSIONS.networkView],
  finance: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.customerView, PERMISSIONS.customerManage, PERMISSIONS.financeView, PERMISSIONS.financeManage, PERMISSIONS.creditManage, PERMISSIONS.invoiceManage, PERMISSIONS.reportsView, PERMISSIONS.reportsFinancial, PERMISSIONS.auditView, PERMISSIONS.networkView],
  auditor: [PERMISSIONS.dashboard, PERMISSIONS.shipmentView, PERMISSIONS.bagView, PERMISSIONS.manifestView, PERMISSIONS.deliveryView, PERMISSIONS.customerView, PERMISSIONS.financeView, PERMISSIONS.networkView, PERMISSIONS.reportsView, PERMISSIONS.reportsFinancial, PERMISSIONS.auditView, PERMISSIONS.exceptionView],
};

export function hasPermission(actor: Pick<ActorContext, "permissions">, permission: string): boolean {
  return actor.permissions.includes("*") || actor.permissions.includes(permission);
}

export function assertPermission(actor: Pick<ActorContext, "permissions">, permission: string): void {
  if (!hasPermission(actor, permission)) throw new ForbiddenError(`Missing permission: ${permission}`);
}

export function assertNoAuditWrite(actor: ActorContext): void {
  if (actor.role === "auditor") throw new ForbiddenError("Auditor accounts are read-only");
}
