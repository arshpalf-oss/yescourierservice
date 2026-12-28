import type { Metadata } from "next";
import { NotificationCenter } from "@/components/admin/notification-center";
import { PageHeading } from "@/components/admin/admin-page";

export const metadata: Metadata = { title: "Notifications" };
export default function NotificationsPage() {
  return <div><PageHeading eyebrow="Durable in-app events" title="Notifications" description="Operational alerts saved for your authorized locations. These are not SMS, WhatsApp, email or push messages." /><div className="mt-6"><NotificationCenter /></div></div>;
}
