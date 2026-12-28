import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { assertPermission, canViewCustomerFinance, hasPermission, PERMISSIONS } from "@/lib/permissions";
import { listAccessibleBranches } from "@/lib/domain/queries";
import { listCustomers } from "@/lib/domain/customers";
import { getSettings } from "@/lib/domain/settings";
import { RateCard } from "@/models/core";
import { BookingForm } from "@/components/admin/booking-form";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New Counter Booking" };
export default async function NewBookingPage() {
  const actor = await requirePageActor(crypto.randomUUID()); assertPermission(actor, PERMISSIONS.bookingCreate);
  const [branchDocs, settings] = await Promise.all([listAccessibleBranches(actor), getSettings()]);
  const customers = hasPermission(actor, PERMISSIONS.customerView) ? await listCustomers(actor) : [];
  const serviceTypes = (await RateCard.distinct("serviceType", { active: true, $or: [{ archivedAt: { $exists: false } }, { archivedAt: null }] })).filter((value): value is string => Boolean(value));
  if (!serviceTypes.length) serviceTypes.push("standard");
  const canViewFinance = canViewCustomerFinance(actor);
  const customerOptions = customers.map((item) => ({ _id: String(item._id), customerCode: item.customerCode, name: item.name, company: item.company, type: item.type, accountStatus: item.accountStatus,
    ...(canViewFinance ? { creditLimit: item.creditLimit, codLimit: item.codLimit, outstandingBalance: item.outstandingBalance, codOutstanding: item.codOutstanding } : {}), homeBranch: String(item.homeBranch) }));
  const branches = branchDocs.map((branch) => ({ _id: String(branch._id), name: branch.name, code: branch.code, city: branch.city, state: branch.state, locationType: branch.locationType, capabilities: branch.capabilities }));
  return <div className="mx-auto max-w-6xl"><div className="mb-7"><p className="text-xs font-black uppercase tracking-[.16em] text-brand-600">Counter operations</p><h1 className="admin-title mt-1">Create a courier booking</h1><p className="admin-subtitle">Capture immutable sender, receiver, price and payment snapshots. An AWB is allocated only after all server checks pass.</p></div><BookingForm {...serialize({ branches, customers: customerOptions, serviceTypes, rules: settings.bookingFields, canOverride: hasPermission(actor, PERMISSIONS.priceOverride), defaultWeight: settings.operations.defaultActualWeight, canViewFinance })} /></div>;
}
