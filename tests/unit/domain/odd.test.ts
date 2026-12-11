import { describe, expect, it } from 'vitest';
import { chooseOddDecoy, pickOddSpawn } from '../../../src/domain/gameplay/odd';

const normalize = (t: string) => String(t).toLowerCase();
const displayText = (item: any) => String(item.text || '');

describe('odd domain', () => {
  it('chooses a decoy different from target and not on screen', () => {
    const decoy = chooseOddDecoy(
      { text: 'A' } as any,
      { id: 't', items: [{ text: 'A' }, { text: 'B' }, { text: 'C' }] } as any,
      (items) => items[0],
      displayText,
      normalize,
      ['b']
    );
    expect(decoy?.text).toBe('C');
  });

  it('spawns target when missing, otherwise spawns decoy when absent', () => {
    const miss = pickOddSpawn({ target: { text: 'A' } as any, decoy: { text: 'B' } as any, screenTexts: ['B'], missCount: 1, displayText, normalize });
    expect(miss.item?.text).toBe('A');
    expect(miss.missCount).toBe(0);

    const decoy = pickOddSpawn({ target: { text: 'A' } as any, decoy: { text: 'B' } as any, screenTexts: ['A'], missCount: 1, displayText, normalize });
    expect(decoy.item?.text).toBe('B');
    expect(decoy.missCount).toBe(2);
  });
});
