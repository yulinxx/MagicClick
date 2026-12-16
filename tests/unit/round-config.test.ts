import { describe, expect, it } from 'vitest';
import { minTargetTotal, resolveTargetTotal, currentTargetTotal, calcStars } from '../../src/app/game/round-config';

describe('round-config', () => {
  it('minTargetTotal uses MIN_TARGET_TOTAL then TARGET_TOTAL then fallback', () => {
    expect(minTargetTotal({ MIN_TARGET_TOTAL: 10, TARGET_TOTAL: 20 })).toBe(10);
    expect(minTargetTotal({ TARGET_TOTAL: 15 })).toBe(15);
    expect(minTargetTotal({})).toBe(20);
  });

  it('resolveTargetTotal clamps to min', () => {
    const cfg = { MIN_TARGET_TOTAL: 10, TARGET_TOTAL: 20 };
    expect(resolveTargetTotal(cfg, { targetTotal: 5 })).toBe(10);
    expect(resolveTargetTotal(cfg, { targetTotal: 25 })).toBe(25);
    expect(resolveTargetTotal(cfg, null)).toBe(20);
  });

  it('currentTargetTotal clamps to min', () => {
    const cfg = { MIN_TARGET_TOTAL: 10, TARGET_TOTAL: 20 };
    expect(currentTargetTotal(cfg, 5)).toBe(10);
    expect(currentTargetTotal(cfg, 30)).toBe(30);
  });

  it('calcStars picks highest rule met', () => {
    const rules = [
      { minPercent: 1.0, stars: 3 },
      { minPercent: 0.8, stars: 2 },
      { minPercent: 0.6, stars: 1 }
    ];
    expect(calcStars(1.0, rules)).toBe(3);
    expect(calcStars(0.85, rules)).toBe(2);
    expect(calcStars(0.5, rules)).toBe(0);
  });
});
