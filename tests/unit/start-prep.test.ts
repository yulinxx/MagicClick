import { describe, expect, it, vi } from 'vitest';
import { minTargetTotalFromConfig, resolveTargetTotalFromConfig, prepareRoundSetup } from '../../src/app/game/start-prep';

describe('start-prep', () => {
  it('minTargetTotalFromConfig falls back correctly', () => {
    expect(minTargetTotalFromConfig({ MIN_TARGET_TOTAL: 8 })).toBe(8);
    expect(minTargetTotalFromConfig({ TARGET_TOTAL: 12 })).toBe(12);
    expect(minTargetTotalFromConfig({} as any)).toBe(20);
  });

  it('resolveTargetTotalFromConfig uses shared clamp', () => {
    const cfg = { MIN_TARGET_TOTAL: 10, TARGET_TOTAL: 20 };
    expect(resolveTargetTotalFromConfig(cfg as any, { targetTotal: 5 } as any)).toBe(10);
    expect(resolveTargetTotalFromConfig(cfg as any, null)).toBe(20);
  });

  it('prepareRoundSetup selects level by selectedLevelId and computes totals', () => {
    const cfg = {
      MIN_TARGET_TOTAL: 5,
      TARGET_TOTAL: 20,
      PASS_RATE: 0.8,
      LEVELS: [
        { levelId: 'L1', targetTotal: 3, passRate: 0.7, soundPackId: 's1' },
        { levelId: 'L2', targetTotal: 10 }
      ]
    };
    const topic = { id: 't1', items: [{ text: 'a' }, { text: 'b' }] };
    const res = prepareRoundSetup({ config: cfg as any, topic: topic as any, selectedLevelId: 'L1' });
    expect(res.level?.levelId).toBe('L1');
    expect(res.targetTotal).toBe(5); // clamped to MIN_TARGET_TOTAL
    expect(res.passRate).toBe(0.7);
    expect(res.currentLevelId).toBe('L1');
    expect(res.soundPackId).toBe('s1');
    expect(res.itemsForPool.length).toBe(2);
  });

  it('prepareRoundSetup shuffles non-math items when utilsShuffle provided', () => {
    const cfg = { MIN_TARGET_TOTAL: 5, TARGET_TOTAL: 20, LEVELS: [] };
    const topic = { id: 't1', items: [1, 2, 3] };
    const shuffle = vi.fn((arr: unknown[]) => { arr.reverse(); });
    const res = prepareRoundSetup({ config: cfg as any, topic: topic as any, utilsShuffle: shuffle });
    expect(shuffle).toHaveBeenCalledTimes(1);
    expect(res.itemsForPool).toEqual([3, 2, 1]);
  });

  it('prepareRoundSetup does not shuffle math topics', () => {
    const cfg = { MIN_TARGET_TOTAL: 5, TARGET_TOTAL: 20, LEVELS: [] };
    const topic = { id: 'm1', generator: 'math', items: [1, 2, 3] };
    const shuffle = vi.fn();
    const res = prepareRoundSetup({ config: cfg as any, topic: topic as any, utilsShuffle: shuffle });
    expect(shuffle).not.toHaveBeenCalled();
    expect(res.itemsForPool).toEqual([1, 2, 3]);
  });

  it('prepareRoundSetup falls back to topic.levelId then topic.id for level lookup', () => {
    const cfg = {
      MIN_TARGET_TOTAL: 5,
      TARGET_TOTAL: 20,
      PASS_RATE: 0.9,
      LEVELS: [
        { levelId: 'L-by-topic', targetTotal: 8, passRate: 0.85 },
        { categoryId: 'cat1', levelId: 'L-by-cat', targetTotal: 9 }
      ]
    };
    const topic1 = { id: 't1', levelId: 'L-by-topic', items: [1] };
    const res1 = prepareRoundSetup({ config: cfg as any, topic: topic1 as any });
    expect(res1.currentLevelId).toBe('L-by-topic');
    expect(res1.targetTotal).toBe(8);

    const topic2 = { id: 'cat1', items: [1] };
    const res2 = prepareRoundSetup({ config: cfg as any, topic: topic2 as any });
    expect(res2.currentLevelId).toBe('L-by-cat');
  });

  it('prepareRoundSetup handles missing topic/items and null levels gracefully', () => {
    const cfg = { MIN_TARGET_TOTAL: 6, TARGET_TOTAL: 20, PASS_RATE: 0.9, LEVELS: [] };
    const res = prepareRoundSetup({ config: cfg as any, topic: null as any });
    expect(res.level).toBeNull();
    expect(res.targetTotal).toBe(20); // clamped to max(MIN, TARGET)=20? minTargetTotalFromConfig uses MIN or TARGET or 20; here MIN 6, so max(6,20)=20
    expect(res.itemsForPool).toEqual([]);
    expect(res.currentLevelId).toContain('level');
  });
});
