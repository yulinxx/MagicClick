export type Grid = { cols: number; rows: number; cellW: number; cellH: number; score?: number };

export function textFit(text: unknown, fontPx: number, availW: number, langFactor: number): number {
  const len = Math.max(1, String(text || '').length);
  const estimate = len * Math.max(1, fontPx) * langFactor;
  return Math.min(1, Math.max(0.6, availW / estimate));
}

/** Fixed find-grid: only exact cols×rows matrices, so every row is symmetric. */
export function neatGrid(
  n: number,
  areaW: number,
  areaH: number,
  chooseGrid: (n: number, areaW: number, areaH: number) => Grid
): Grid {
  let best: Grid | null = null;
  for (let cols = 1; cols <= n; cols++) {
    if (n % cols) continue;
    const rows = n / cols;
    const cellW = areaW / cols;
    const cellH = areaH / rows;
    const score = Math.min(cellW, cellH);
    if (!best || (best.score ?? -1) < score) best = { cols, rows, cellW, cellH, score };
  }
  if (!best || best.cols === 1 || best.rows === 1) return chooseGrid(n, areaW, areaH);
  return best;
}

export function pickMatrixCount(
  requested: number,
  area: { width: number; height: number },
  opts: { minTouch: number; findMin: number; findMax: number }
): number {
  const minTouch = opts.minTouch;
  const options: Array<{ n: number; size: number; fits: boolean }> = [];
  for (let cols = 2; cols <= opts.findMax; cols++) {
    for (let rows = 2; cols * rows <= opts.findMax; rows++) {
      const n = cols * rows;
      if (n < opts.findMin) continue;
      const size = Math.min((area.width / cols) * 0.86, (area.height / rows) * 0.58);
      options.push({ n, size, fits: size >= minTouch });
    }
  }
  const fitting = options.filter(o => o.fits);
  if (fitting.length) {
    fitting.sort((a, b) => Math.abs(a.n - requested) - Math.abs(b.n - requested)
      || Number(b.n >= requested) - Number(a.n >= requested)
      || b.size - a.size);
    return fitting[0].n;
  }
  options.sort((a, b) => b.size - a.size);
  return options[0].n;
}
