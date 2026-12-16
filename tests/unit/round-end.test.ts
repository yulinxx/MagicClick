import { describe, expect, it } from 'vitest';
import { computeRoundResult, buildEndScreenText, shouldExitForEmptyNoAnswers } from '../../src/app/game/round-end';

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

describe('round-end buildEndScreenText', () => {
  it('perfect no wrong clicks', () => {
    const t = buildEndScreenText({ stars: 3, pass: true, wrongClicks: 0, skipped: 0, done: 10, total: 10 });
    expect(t.title).toContain('全部答对');
  });
  it('pass but not 3 stars', () => {
    const t = buildEndScreenText({ stars: 2, pass: true, wrongClicks: 1, skipped: 0, done: 9, total: 10 });
    expect(t.title).toContain('闯关成功');
    expect(t.detail).toContain('点错 1 次');
  });
  it('fail', () => {
    const t = buildEndScreenText({ stars: 0, pass: false, wrongClicks: 5, skipped: 1, done: 5, total: 10 });
    expect(t.title).toContain('再试一次');
    expect(t.detail).toContain('跳过 1 次');
  });
});

describe('round-end shouldExitForEmptyNoAnswers', () => {
  it('exits only when empty pool and no progress', () => {
    expect(shouldExitForEmptyNoAnswers({ hasItems: false, correctOnce: 0, wrongClicks: 0 })).toBe(true);
    expect(shouldExitForEmptyNoAnswers({ hasItems: false, correctOnce: 1, wrongClicks: 0 })).toBe(false);
    expect(shouldExitForEmptyNoAnswers({ hasItems: false, correctOnce: 0, wrongClicks: 1 })).toBe(false);
    expect(shouldExitForEmptyNoAnswers({ hasItems: true, correctOnce: 0, wrongClicks: 0 })).toBe(false);
  });
});
