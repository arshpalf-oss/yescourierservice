/** True for finite rupee amounts with cent precision, allowing only float noise. */
export function isCentAmount(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const scaled = value * 100;
  if (!Number.isFinite(scaled)) return false;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 8;
  return Math.abs(scaled - Math.round(scaled)) <= tolerance;
}

export function toCents(value: number): number {
  return Math.round(value * 100);
}
