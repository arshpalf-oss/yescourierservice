import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/shared/toast";

export const metadata: Metadata = {
  title: { default: "Yes Courier Service | Every handover accounted for", template: "%s | Yes Courier Service" },
  description: "Courier booking, parcel tracking, branch and hub operations, and accountable last-mile delivery across the YCS network.",
  applicationName: "Yes Courier Service",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#102a2e" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><ToastProvider>{children}</ToastProvider></body></html>;
}
