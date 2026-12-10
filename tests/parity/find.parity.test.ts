import { describe, expect, it } from 'vitest';
import { pickFindSpawn, judgeFindAnswer } from '../../src/domain/gameplay/find';

function legacyPick(input: {
  target: any;
  topic: any;
  screenTexts: string[];
  missCount: number;
  pick: (items: any[]) => any;
  displayText: (item: any) => string;
  normalize: (text: string) => string;
}) {
  const target = input.target;
  const topic = input.topic;
  if (!target || !topic) return { item: null, missCount: input.missCount || 0 };
  const screen = new Set(input.screenTexts.map(t => input.normalize(t)));
  const targetShown = screen.has(input.normalize(input.displayText(target)));
  const miss = input.missCount || 0;
  if (!targetShown) return { item: target, missCount: 0 };
  const pool = (topic.items || []).filter((i: any) => i.text !== target.text && !screen.has(input.normalize(input.displayText(i))));
  if (pool.length > 0) return { item: input.pick(pool), missCount: miss + 1 };
  return { item: null, missCount: miss };
}

describe('find parity', () => {
  const normalize = (t: string) => String(t).toLowerCase();
  const displayText = (item: any) => String(item.text || '');
  const pick = (items: any[]) => items[0];

  const cases = [
    {
      name: 'target missing on screen',
      input: { target: { text: 'A' }, topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }] }, screenTexts: ['B'], missCount: 2, pick, displayText, normalize }
    },
    {
      name: 'target present pick distractor',
      input: { target: { text: 'A' }, topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }, { text: 'C' }] }, screenTexts: ['a'], missCount: 0, pick, displayText, normalize }
    },
    {
      name: 'no distractor left',
      input: { target: { text: 'A' }, topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }] }, screenTexts: ['A', 'B'], missCount: 5, pick, displayText, normalize }
    }
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(pickFindSpawn(c.input as any)).toEqual(legacyPick(c.input));
    });
  }

  it('judge parity', () => {
    const normalize2 = (t: string) => String(t).toLowerCase();
    const legacyJudge = (target: any, targetDisplay: string, clicked: string) => {
      if (!target) return 'ignore';
      return normalize2(clicked) === normalize2(targetDisplay) ? 'correct' : 'wrong';
    };
    expect(judgeFindAnswer({ target: { text: 'Dog' } as any, targetDisplayText: 'Dog', clickedDisplayText: 'dog', normalize: normalize2 }).outcome)
      .toBe(legacyJudge({ text: 'Dog' }, 'Dog', 'dog'));
    expect(judgeFindAnswer({ target: { text: 'Dog' } as any, targetDisplayText: 'Dog', clickedDisplayText: 'cat', normalize: normalize2 }).outcome)
      .toBe(legacyJudge({ text: 'Dog' }, 'Dog', 'cat'));
  });
});
