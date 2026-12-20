import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Yes Courier Service",
    short_name: "YCS",
    description: "Courier booking, tracking and accountable delivery operations.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f6fa",
    theme_color: "#151d3f",
    icons: [
      { src: "/icons/ycs-mark-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/ycs-mark-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
