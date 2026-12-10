import { describe, expect, it } from 'vitest';
import { pickFindSpawn, judgeFindAnswer } from '../../../src/domain/gameplay/find';

const normalize = (text: string) => String(text).toLowerCase();
const displayText = (item: any) => String(item.text || '');

describe('find domain', () => {
  it('returns target when target is not on screen and resets miss count', () => {
    const res = pickFindSpawn({
      target: { text: 'A' } as any,
      topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }] } as any,
      screenTexts: ['B'],
      missCount: 3,
      pick: (items) => items[0],
      displayText,
      normalize
    });
    expect(res.item?.text).toBe('A');
    expect(res.missCount).toBe(0);
  });

  it('picks a distractor not already on screen when target is present', () => {
    const res = pickFindSpawn({
      target: { text: 'A' } as any,
      topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }, { text: 'C' }] } as any,
      screenTexts: ['A', 'B'],
      missCount: 1,
      pick: (items) => items[0],
      displayText,
      normalize
    });
    expect(res.item?.text).toBe('C');
    expect(res.missCount).toBe(2);
  });

  it('returns null when no distractor is available', () => {
    const res = pickFindSpawn({
      target: { text: 'A' } as any,
      topic: { id: 't', items: [{ text: 'A' }, { text: 'B' }] } as any,
      screenTexts: ['A', 'B'],
      missCount: 2,
      pick: (items) => items[0],
      displayText,
      normalize
    });
    expect(res.item).toBeNull();
    expect(res.missCount).toBe(2);
  });

  it('judges hit case-insensitively', () => {
    expect(judgeFindAnswer({
      target: { text: 'Apple' } as any,
      targetDisplayText: 'Apple',
      clickedDisplayText: 'apple',
      normalize
    }).outcome).toBe('correct');

    expect(judgeFindAnswer({
      target: { text: 'Apple' } as any,
      targetDisplayText: 'Apple',
      clickedDisplayText: 'banana',
      normalize
    }).outcome).toBe('wrong');
  });
});
