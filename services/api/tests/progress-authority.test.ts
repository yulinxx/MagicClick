import { describe, expect, it } from 'vitest';
import { createMemoryProgressAuthority } from '../src/progress-authority';

describe('服务端权威进度', () => {
  it('同一幂等键重复提交不重复发奖', () => {
    const authority = createMemoryProgressAuthority();
    const event = { id: 'evt-1', type: 'answer' as const, payload: { coins: 2, correct: true } };
    const first = authority.commit('child-1', event);
    const second = authority.commit('child-1', event);
    expect(first.coins).toBe(2);
    expect(second).toEqual(first);
    expect(second.version).toBe(1);
  });

  it('奖励数值由服务端裁剪，版本只由服务端递增', () => {
    const authority = createMemoryProgressAuthority();
    const snapshot = authority.commit('child-1', {
      id: 'evt-2',
      type: 'level_complete',
      payload: { levelId: 'zh-chars-lv1', coins: 999, stars: 99 }
    });
    expect(snapshot.coins).toBe(10);
    expect(snapshot.stars['zh-chars-lv1']).toBe(3);
    expect(snapshot.version).toBe(1);
  });

  it('不同孩子档案互不影响', () => {
    const authority = createMemoryProgressAuthority();
    authority.commit('a', { id: 'e', type: 'answer', payload: { coins: 1, correct: true } });
    expect(authority.load('b').coins).toBe(0);
  });
});
