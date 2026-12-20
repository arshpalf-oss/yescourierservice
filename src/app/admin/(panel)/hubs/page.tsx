import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { listLocations, listRegions } from "@/lib/domain/admin-directory";
import { adminListSchema } from "@/lib/validation/schemas";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { FilterForm, PageHeading, Pagination } from "@/components/admin/admin-page";
import { LocationDirectory, type LocationRow, type RegionRow } from "@/components/admin/location-directory";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hubs" };
export default async function HubsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, page: raw.page, limit: 25 });
  const canManage = hasPermission(actor, PERMISSIONS.networkManage);
  const [data, regions] = await Promise.all([listLocations(actor, input, "hub"), canManage ? listRegions(actor) : Promise.resolve([])]);
  return <div><PageHeading eyebrow="Network directory" title="Sorting & transit hubs" description="View hub capacity, capabilities, contact details and operating status without losing regional scope." /><FilterForm action="/admin/hubs" query={raw.q} status={raw.status} statuses={["active", "inactive", "archived"]} placeholder="Search hub, code, city or state" /><LocationDirectory rows={data.rows as unknown as LocationRow[]} type="hub" regions={regions as unknown as RegionRow[]} canManage={canManage} /><Pagination basePath="/admin/hubs" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ status: raw.status }} /></div>;
}
