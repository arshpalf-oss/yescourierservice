import type { Metadata } from "next";
import { redirect } from "next/navigation";
export const metadata: Metadata = { title: "Bookings" };
export default function BookingsPage() {
  redirect("/admin/shipments");
}
