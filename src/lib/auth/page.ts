import { redirect } from "next/navigation";
import { actorFromUser, getSessionUser } from "@/lib/auth/session";
import type { ActorContext } from "@/types/domain";

/** Server-component guard: expected signed-out/rider navigations redirect without API-style error logs. */
export async function requirePageActor(requestId: string): Promise<ActorContext> {
  const user = await getSessionUser();
  if (!user) redirect("/admin/login");
  if (user.role === "delivery_rider") redirect("/rider/dashboard");
  return actorFromUser(user, requestId);
}

/** Rider pages need their own redirect contract; API getActor() behavior remains unchanged. */
export async function requireRiderPageActor(requestId: string): Promise<ActorContext> {
  const user = await getSessionUser();
  if (!user) redirect("/rider/login");
  if (user.role !== "delivery_rider") redirect("/admin/dashboard");
  return actorFromUser(user, requestId);
}
