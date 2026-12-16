import { describe, expect, it } from 'vitest';
import { computeRoundResult } from '../../src/app/game/round-end';

describe('round-end computeRoundResult', () => {
  const starRules = [
    { minPercent: 100, stars: 3 },
    { minPercent: 80, stars: 2 },
    { minPercent: 60, stars: 1 }
  ];

  it('computes perfect run', () => {
    const r = computeRoundResult({ done: 10, total: 10, wrongClicks: 0, skipped: 0, passRate: 0.9, starRules });
    expect(r.percent).toBe(100);
    expect(r.pass).toBe(true);
    expect(r.stars).toBe(3);
    expect(r.accuracy).toBe(1);
  });

  it('wrong clicks reduce accuracy and stars', () => {
    const r = computeRoundResult({ done: 8, total: 10, wrongClicks: 2, skipped: 0, passRate: 0.9, starRules });
    expect(r.attempts).toBe(10);
    expect(r.accuracy).toBeCloseTo(0.8);
    expect(r.percent).toBe(80);
    expect(r.stars).toBe(2);
  });

  it('skipped does not count as wrong in attempts', () => {
    const r = computeRoundResult({ done: 10, total: 12, wrongClicks: 0, skipped: 2, passRate: 0.9, starRules });
    expect(r.attempts).toBe(10);
    expect(r.percent).toBe(100);
  });

  it('fails when below passRate', () => {
    const r = computeRoundResult({ done: 5, total: 10, wrongClicks: 5, skipped: 0, passRate: 0.9, starRules });
    expect(r.pass).toBe(false);
    expect(r.percent).toBe(50);
    expect(r.stars).toBe(0);
  });
});
