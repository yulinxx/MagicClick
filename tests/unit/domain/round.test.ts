import { describe, expect, it } from 'vitest';
import { accept, present, startRound } from '../../../src/domain/gameplay/round';
import type { Gameplay, Verdict } from '../../../src/domain/gameplay/contract';
import type { Item, Topic } from '../../../src/domain/model';

const topic: Topic = { id: 'demo', items: [{ text: 'A' }, { text: 'B' }] };
const shared = {
  topic,
  target: { text: 'A' } as Item,
  items: topic.items || [],
  screenTexts: ['A', 'B'],
  missCount: 0
};

function stub(overrides: Partial<Gameplay<any>> = {}): Gameplay<any> {
  return {
    id: 'stub',
    family: 'stub',
    label: '测试玩法',
    priority: 0,
    interaction: 'tap',
    supports: () => true,
    startRound: () => ({ prompt: null, started: 1 }),
    present: (round: any) => ({ items: round.started ? [{ item: { text: 'A' }, displayText: 'A' }] : [] }),
    prompt: () => ({ text: '找出 A' }),
    pickSpawn: () => null,
    accept: (_round: any, input: any): Verdict => ({
      outcome: input.displayText === 'A' ? 'correct' : 'wrong',
      countWrong: input.displayText !== 'A'
    }),
    effects: (_round: any, verdict: Verdict) => [{ type: verdict.outcome }],
    ...overrides
  };
}

describe('领域回合三件套', () => {
  it('startRound 必须经过领域入口并校验 shared.topic', () => {
    expect(startRound(stub(), { shared, randomPick: items => items[0] })).toMatchObject({ started: 1 });
    expect(() => startRound(stub(), { shared: { ...shared, topic: null as any }, randomPick: items => items[0] }))
      .toThrow(/shared\.topic/);
  });

  it('present 归一化 items 并在缺少 prompt 时回落到玩法 prompt()', () => {
    const view = present(stub(), { prompt: null, started: 1 }, shared);
    expect(view.items).toHaveLength(1);
    expect(view.prompt).toEqual({ text: '找出 A' });
    const empty = present(stub({ present: () => ({}) as any }), { prompt: null, started: 1 }, shared);
    expect(empty.items).toEqual([]);
  });

  it('accept 追加语义特效，播放方式留给 Web 适配层', () => {
    const hit = accept(stub(), { prompt: null, started: 1 }, {
      item: { text: 'A' }, displayText: 'A', target: { text: 'A' }
    });
    expect(hit.outcome).toBe('correct');
    expect(hit.effects).toEqual([{ type: 'correct' }]);
    const miss = accept(stub(), { prompt: null, started: 1 }, {
      item: { text: 'B' }, displayText: 'B', target: { text: 'A' }
    });
    expect(miss.countWrong).toBe(true);
  });

  it('缺少契约实现时显式失败，不允许运行时静默降级', () => {
    expect(() => startRound({} as any, { shared, randomPick: items => items[0] })).toThrow(/startRound\/present\/accept/);
  });
});
