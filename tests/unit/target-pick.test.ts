import { describe, expect, it } from 'vitest';
import { computeRecentWindowSize, selectTargetFromPool, updateRecentTexts } from '../../src/app/game/target-pick';

describe('target-pick computeRecentWindowSize', () => {
  it('returns 0 for <=1 unique', () => {
    expect(computeRecentWindowSize(0)).toBe(0);
    expect(computeRecentWindowSize(1)).toBe(0);
  });
  it('computes window based on unique count', () => {
    expect(computeRecentWindowSize(2)).toBe(1);
    expect(computeRecentWindowSize(3)).toBe(1);
    expect(computeRecentWindowSize(6)).toBe(2);
    expect(computeRecentWindowSize(15)).toBe(5);
    expect(computeRecentWindowSize(30)).toBe(5);
  });
});

describe('target-pick selectTargetFromPool', () => {
  const pool = [{ text: 'a' }, { text: 'b' }, { text: 'c' }];
  it('picks first not in recent when winSize>0', () => {
    const res = selectTargetFromPool({ pool, recentTexts: ['a'], winSize: 2, prevText: null });
    expect(res.index).toBe(1);
    expect(res.resetRecent).toBe(false);
  });
  it('resets recent if all in recent', () => {
    const res = selectTargetFromPool({ pool, recentTexts: ['a','b','c'], winSize: 2, prevText: null });
    expect(res.index).toBe(0);
    expect(res.resetRecent).toBe(true);
  });
  it('avoids prevText when possible', () => {
    const res = selectTargetFromPool({ pool, recentTexts: [], winSize: 0, prevText: 'a' });
    expect(pool[res.index].text).not.toBe('a');
  });
});

describe('target-pick updateRecentTexts', () => {
  it('appends and trims to winSize', () => {
    expect(updateRecentTexts(['a'], 'b', 2)).toEqual(['a','b']);
    expect(updateRecentTexts(['a','b'], 'c', 2)).toEqual(['b','c']);
    expect(updateRecentTexts(['a'], 'b', 0)).toEqual(['a']);
  });
});
