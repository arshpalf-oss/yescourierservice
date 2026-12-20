import type { Metadata } from "next";
import { requirePageActor } from "@/lib/auth/page";
import { listLocations, listRegions } from "@/lib/domain/admin-directory";
import { adminListSchema } from "@/lib/validation/schemas";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { FilterForm, PageHeading, Pagination } from "@/components/admin/admin-page";
import { LocationDirectory, type LocationRow, type RegionRow } from "@/components/admin/location-directory";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Branches" };
export default async function BranchesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor(crypto.randomUUID()); const raw = await searchParams;
  const input = adminListSchema.parse({ q: raw.q, status: raw.status, page: raw.page, limit: 25 });
  const canManage = hasPermission(actor, PERMISSIONS.networkManage);
  const [data, regions] = await Promise.all([listLocations(actor, input, "branch"), canManage ? listRegions(actor) : Promise.resolve([])]);
  return <div><PageHeading eyebrow="Network directory" title="Branches" description="Booking, pickup, delivery and returns locations within your authorized branch or regional scope." /><FilterForm action="/admin/branches" query={raw.q} status={raw.status} statuses={["active", "inactive", "archived"]} placeholder="Search name, code, city or state" /><LocationDirectory rows={data.rows as unknown as LocationRow[]} type="branch" regions={regions as unknown as RegionRow[]} canManage={canManage} /><Pagination basePath="/admin/branches" page={data.page} pages={data.pages} total={data.total} query={raw.q} parameters={{ status: raw.status }} /></div>;
}
