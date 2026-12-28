import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/shared/toast";
import { AppearanceProvider } from "@/components/shared/appearance-provider";
import { AppearanceSettings } from "@/components/shared/appearance-settings";
import { PwaRegistrar } from "@/components/shared/pwa-status";

export const metadata: Metadata = {
  title: { default: "Yes Courier Service | Every handover accounted for", template: "%s | Yes Courier Service" },
  description: "Courier booking, parcel tracking, branch and hub operations, and accountable last-mile delivery across the YCS network.",
  applicationName: "Yes Courier Service",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#151d3f" };

const appearanceBootstrap = `(function(){try{var p=JSON.parse(localStorage.getItem("ycs-appearance-v1")||"{}");var r=document.documentElement;r.dataset.accent=p.accent==="blue"?"blue":"red";r.dataset.density=p.density==="compact"?"compact":"comfortable";r.dataset.headerTheme=p.headerTheme==="light"?"light":"dark";r.dataset.motion=p.motion===false?"reduced":"full";}catch(e){var r=document.documentElement;r.dataset.accent="red";r.dataset.density="comfortable";r.dataset.headerTheme="dark";r.dataset.motion="full";}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-accent="red" data-density="comfortable" data-header-theme="dark" data-motion="full" suppressHydrationWarning>
    <head><script id="ycs-appearance-bootstrap" dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} /></head>
    <body><AppearanceProvider><ToastProvider>{children}<AppearanceSettings /><PwaRegistrar /></ToastProvider></AppearanceProvider></body>
  </html>;
}
