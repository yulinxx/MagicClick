import { describe, expect, it } from 'vitest';
import { normalizeFindKey, toTraditional } from '../../../src/domain/gameplay/text-policy';

describe('text-policy', () => {
  it('normalizes traditional/simplified for judgment', () => {
    expect(toTraditional('门')).toBe('門');
    expect(normalizeFindKey('门')).toBe(normalizeFindKey('門'));
  });

  it('uses item.trad when provided', () => {
    expect(toTraditional('干', { text: '干', trad: '乾' } as any)).toBe('乾');
  });
});
