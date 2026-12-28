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
  notificationsView: "notifications.view",
  notificationsManage: "notifications.manage",
  masterView: "master.view",
  masterManage: "master.manage",
  loadIntimationView: "load_intimation.view",
  loadIntimationManage: "load_intimation.manage",
  householdGoodsView: "household_goods.view",
  householdGoodsManage: "household_goods.manage",
  consentView: "consent.view",
  consentManage: "consent.manage",
  ewayBillView: "eway_bill.view",
  ewayBillManage: "eway_bill.manage",
  ledgerView: "ledger.view",
  ledgerManage: "ledger.manage",
  releaseManage: "release.manage",
  scanBulk: "scan.bulk",
  documentView: "document.view",
  documentManage: "document.manage",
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

// New read permissions are additive; existing role contracts remain intact.
for (const permissions of Object.values(DEFAULT_ROLE_PERMISSIONS)) {
  if (!permissions.includes("*")) {
    if (!permissions.includes(PERMISSIONS.notificationsView)) permissions.push(PERMISSIONS.notificationsView);
    if (!permissions.includes(PERMISSIONS.documentView)) permissions.push(PERMISSIONS.documentView);
  }
}
const grant = (roles: Role[], ...permissions: string[]) => {
  for (const role of roles) {
    const target = DEFAULT_ROLE_PERMISSIONS[role];
    if (!target.includes("*")) for (const permission of permissions) if (!target.includes(permission)) target.push(permission);
  }
};
const managers: Role[] = ["national_operations", "regional_manager", "branch_manager", "hub_manager"];
grant(managers, PERMISSIONS.masterView, PERMISSIONS.masterManage, PERMISSIONS.loadIntimationView, PERMISSIONS.loadIntimationManage,
  PERMISSIONS.householdGoodsView, PERMISSIONS.householdGoodsManage, PERMISSIONS.consentView, PERMISSIONS.consentManage,
  PERMISSIONS.ewayBillView, PERMISSIONS.ewayBillManage);
grant(["dispatcher", "booking_staff", "hub_staff", "customer_support"], PERMISSIONS.masterView, PERMISSIONS.loadIntimationView,
  PERMISSIONS.householdGoodsView, PERMISSIONS.consentView, PERMISSIONS.ewayBillView);
grant(["booking_staff"], PERMISSIONS.householdGoodsManage);
grant(["dispatcher", "hub_staff"], PERMISSIONS.loadIntimationManage, PERMISSIONS.ewayBillManage);
grant(["customer_support"], PERMISSIONS.consentManage);
grant(["finance"], PERMISSIONS.masterView, PERMISSIONS.ewayBillView, PERMISSIONS.ledgerView, PERMISSIONS.ledgerManage);
grant(["national_operations", "regional_manager", "branch_manager", "finance"], PERMISSIONS.ledgerView);
grant(["finance"], PERMISSIONS.ledgerManage);
grant(["national_operations", "regional_manager", "branch_manager"], PERMISSIONS.ledgerView);
grant(["delivery_rider"], PERMISSIONS.scanBulk);
grant(["national_operations", "regional_manager", "branch_manager", "hub_manager", "booking_staff", "hub_staff", "dispatcher"], PERMISSIONS.scanBulk);
grant(["auditor"], PERMISSIONS.masterView, PERMISSIONS.loadIntimationView, PERMISSIONS.householdGoodsView,
  PERMISSIONS.consentView, PERMISSIONS.ewayBillView, PERMISSIONS.ledgerView);
grant(["national_operations", "regional_manager", "branch_manager", "hub_manager", "booking_staff", "hub_staff", "dispatcher", "delivery_rider", "customer_support"], PERMISSIONS.documentManage);
// Release metadata is an administrative function; operational and finance roles do not inherit it.
grant(["national_operations", "regional_manager"], PERMISSIONS.releaseManage);

export function hasPermission(actor: Pick<ActorContext, "permissions">, permission: string): boolean {
  const permissions = actor.permissions ?? [];
  return permissions.includes("*") || permissions.includes(permission);
}

export function assertPermission(actor: Pick<ActorContext, "permissions">, permission: string): void {
  if (!hasPermission(actor, permission)) throw new ForbiddenError(`Missing permission: ${permission}`);
}

/** Customer balances, limits, ledger values and financial snapshots are not general shipment data. */
export function canViewCustomerFinance(actor: Pick<ActorContext, "permissions">): boolean {
  return hasPermission(actor, PERMISSIONS.financeView) || hasPermission(actor, PERMISSIONS.reportsFinancial) || hasPermission(actor, PERMISSIONS.ledgerView);
}

export function assertNoAuditWrite(actor: ActorContext): void {
  if (actor.role === "auditor") throw new ForbiddenError("Auditor accounts are read-only");
}
