export function minTargetTotal(config: { MIN_TARGET_TOTAL?: number; TARGET_TOTAL?: number } | null | undefined): number {
  const c = config || {};
  const min = Number(c.MIN_TARGET_TOTAL) || Number(c.TARGET_TOTAL) || 20;
  return min;
}

export function resolveTargetTotal(config: { MIN_TARGET_TOTAL?: number; TARGET_TOTAL?: number } | null | undefined, level: { targetTotal?: number } | null | undefined): number {
  const m = minTargetTotal(config);
  const raw = level && level.targetTotal != null ? level.targetTotal : (config && (config as any).TARGET_TOTAL);
  return Math.max(m, Number(raw) || m);
}

export function currentTargetTotal(config: { MIN_TARGET_TOTAL?: number; TARGET_TOTAL?: number } | null | undefined, stateTargetTotal: unknown): number {
  const m = minTargetTotal(config);
  const raw = stateTargetTotal || (config && (config as any).TARGET_TOTAL);
  return Math.max(m, Number(raw) || m);
}

export function calcStars(percent: number, starRules?: Array<{ minPercent: number; stars: number }>): number {
  const rules = starRules || [];
  for (let i = 0; i < rules.length; i++) {
    if (percent >= rules[i].minPercent) return rules[i].stars;
  }
  return 0;
}
