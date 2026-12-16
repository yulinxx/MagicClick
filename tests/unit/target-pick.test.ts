import { describe, expect, it } from 'vitest';
import { computeRecentWindowSize } from '../../src/app/game/target-pick';

describe('target-pick computeRecentWindowSize', () => {
  it('returns 0 for <=1 unique', () => {
    expect(computeRecentWindowSize(0)).toBe(0);
    expect(computeRecentWindowSize(1)).toBe(0);
  });
  it('computes window based on unique count', () => {
    expect(computeRecentWindowSize(2)).toBe(1); // floor(2/3)=0, max(1,0)=1
    expect(computeRecentWindowSize(3)).toBe(1);
    expect(computeRecentWindowSize(6)).toBe(2);
    expect(computeRecentWindowSize(15)).toBe(5);
    expect(computeRecentWindowSize(30)).toBe(5);
  });
});
