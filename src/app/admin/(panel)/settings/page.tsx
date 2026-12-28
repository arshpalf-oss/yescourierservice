import type { Metadata } from "next";
import Link from "next/link";
import { requirePageActor } from "@/lib/auth/page";
import { getEditableSettings } from "@/lib/domain/settings-admin";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { PageHeading } from "@/components/admin/admin-page";
import { SettingsSectionForm } from "@/components/admin/settings-section-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };
export default async function SettingsPage() {
  const actor = await requirePageActor(crypto.randomUUID()); const settings = await getEditableSettings(actor);
  const canManageContent = hasPermission(actor, PERMISSIONS.contentManage);
  return <div><PageHeading eyebrow="System configuration" title="Settings" description="Operational defaults, booking fields, delivery controls and invoicing. Every section requires an audit reason and passes strict server validation." actions={canManageContent ? <Link href="/admin/website-content" className="inline-flex min-h-11 items-center rounded-xl border bg-white px-4 text-sm font-bold">Edit website content</Link> : undefined} /><div className="mt-6 space-y-5"><SettingsSectionForm section="bookingFields" value={settings.bookingFields} title="Booking fields" description="Required, optional or hidden visibility for sender, receiver, parcel, payment and internal-note fields." /><SettingsSectionForm section="operations" value={settings.operations} title="Operations" description="Volumetric rating, default weight, loose dispatch, custom bag types and document prefixes." /><SettingsSectionForm section="delivery" value={settings.delivery} title="Delivery & returns" description="Attempt limits, reattempt and hold windows, return triggers, override roles, proof requirements and failure reasons." /><SettingsSectionForm section="invoicing" value={settings.invoicing} title="Invoicing" description="Enable invoicing, numbering, financial-year sequence, due days, tax and invoice notes." /><SettingsSectionForm section="householdGoods" value={settings.householdGoods} title="Household goods" description="Enable the module and configure server-side base, packing, storage and declared-value rules. Existing booking snapshots are not rewritten." /><SettingsSectionForm section="ewayBill" value={settings.ewayBill} title="E-Way Bill register" description="Enable the manual register and choose how many days before expiry operational alerts should be created. No GST portal validation is implied." /></div><p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">Configuration changes can affect live booking, delivery and finance behavior. Use a precise audit reason and verify the relevant workflow after saving. Existing shipment and invoice snapshots are not rewritten.</p></div>;
}
