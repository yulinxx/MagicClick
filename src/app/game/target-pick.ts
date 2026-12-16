export function computeRecentWindowSize(uniqueCount: number): number {
  if (uniqueCount <= 1) return 0;
  return Math.min(5, Math.max(1, Math.floor(uniqueCount / 3)));
}

export function selectTargetFromPool(opts: {
  pool: any[];
  recentTexts: string[];
  winSize: number;
  prevText?: string | null;
}): { index: number; resetRecent: boolean } {
  const { pool, recentTexts, winSize, prevText } = opts;
  if (!pool || pool.length === 0) return { index: -1, resetRecent: false };

  let resetRecent = false;
  let pickIdx = -1;
  if (winSize > 0 && recentTexts && recentTexts.length > 0) {
    pickIdx = pool.findIndex(it => !recentTexts.includes(it && it.text));
  }
  if (pickIdx < 0) {
    resetRecent = true;
    pickIdx = 0;
  }
  // avoid repeating prev immediately if possible
  if (prevText && pool.length > 1 && pool[pickIdx] && pool[pickIdx].text === prevText) {
    const alt = pool.findIndex(it => it && it.text !== prevText);
    if (alt >= 0) pickIdx = alt;
  }
  return { index: pickIdx, resetRecent };
}

export function updateRecentTexts(recentTexts: string[], pickedText: string, winSize: number): string[] {
  if (winSize <= 0 || !pickedText) return recentTexts ? [...recentTexts] : [];
  const next = [...(recentTexts || []), pickedText];
  while (next.length > winSize) next.shift();
  return next;
}
