import { PublicHeader } from "@/components/public/public-header";
import { PublicFooter } from "@/components/public/public-footer";
import { getSettings } from "@/lib/domain/settings";

export const dynamic = "force-dynamic";
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSettings();
  return <div className="min-h-screen"><PublicHeader company={settings.company} /><main>{children}</main><PublicFooter company={settings.company} /></div>;
}
