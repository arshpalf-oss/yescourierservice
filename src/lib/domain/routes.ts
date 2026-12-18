import type { ClientSession } from "mongoose";
import { Route } from "@/models/core";

/** Validates the proposed next leg against active routes, without hard-coding cities or hub topology. */
export async function canReachFinalVia(originId: string, viaId: string, finalId: string, session?: ClientSession, maxLegs = 8): Promise<boolean> {
  if (originId === viaId) return false;
  if (viaId === finalId) return true;
  const query = Route.find({ active: true, $or: [{ archivedAt: { $exists: false } }, { archivedAt: null }] }).select("origin destination");
  if (session) query.session(session);
  const routes = await query.lean();
  const firstLeg = routes.some((route) => String(route.origin) === originId && String(route.destination) === viaId);
  if (!firstLeg) return false;
  const adjacency = new Map<string, string[]>();
  for (const route of routes) {
    const origin = String(route.origin);
    const destination = String(route.destination);
    adjacency.set(origin, [...(adjacency.get(origin) ?? []), destination]);
  }
  const queue: { id: string; depth: number }[] = [{ id: viaId, depth: 1 }];
  const visited = new Set<string>([originId, viaId]);
  while (queue.length) {
    const current = queue.shift()!;
    if (current.depth >= maxLegs) continue;
    for (const next of adjacency.get(current.id) ?? []) {
      if (next === finalId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ id: next, depth: current.depth + 1 });
      }
    }
  }
  return false;
}
