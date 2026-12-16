export function computeRecentWindowSize(uniqueCount: number): number {
  if (uniqueCount <= 1) return 0;
  return Math.min(5, Math.max(1, Math.floor(uniqueCount / 3)));
}
