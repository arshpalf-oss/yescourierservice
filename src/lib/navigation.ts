export function sortNavigationItems<T extends { label: string }>(items: readonly T[], mode: "workflow" | "alpha"): T[] {
  if (mode === "workflow") return [...items];
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => left.item.label.localeCompare(right.item.label, "en", { sensitivity: "base" }) || left.index - right.index)
    .map(({ item }) => item);
}

export function safeInternalPath(
  requested: string | null | undefined,
  fallback: string,
  origin = "https://ycs.local",
): string {
  if (
    !requested ||
    !requested.startsWith("/") ||
    requested.startsWith("//") ||
    requested.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(requested) ||
    /%(?:2f|5c)/i.test(requested)
  ) return fallback;

  try {
    const base = new URL(origin);
    const target = new URL(requested, base);
    if (target.origin !== base.origin || !target.pathname.startsWith("/")) return fallback;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
}
