import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { getSettings } from "@/lib/domain/settings";
import { assertPermission, PERMISSIONS } from "@/lib/permissions";
import { PageHeading } from "@/components/admin/admin-page";
import { SettingsSectionForm } from "@/components/admin/settings-section-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website Content" };
export default async function WebsiteContentPage() {
  const actor = await requirePageActor(crypto.randomUUID()); assertPermission(actor, PERMISSIONS.contentManage);
  const settings = await getSettings();
  return <div><PageHeading eyebrow="Public website" title="Website content" description="Edit company identity, landing-page copy, services, process steps, FAQs and legal text. Changes are validated and audited before public pages read them." /><div className="mt-6 space-y-5"><SettingsSectionForm section="company" value={settings.company} title="Company identity" description="Name, contact details, address, GST and CIN used across public and financial content." /><SettingsSectionForm section="website" value={settings.website} title="Landing page & FAQs" description="Hero, about, support, network message, services, process steps and frequently asked questions. Lists use validated JSON editors." /><SettingsSectionForm section="legal" value={settings.legal} title="Privacy & terms" description="Public privacy and shipment terms. Keep legal language accurate and review changes carefully." /></div></div>;
}
