import { describe, expect, it } from 'vitest';
import { shouldCountWrong } from '../../src/app/game/hit-helpers';

describe('hit-helpers shouldCountWrong', () => {
  it('returns true only when outcome wrong and countWrong true', () => {
    expect(shouldCountWrong({ outcome: 'wrong', countWrong: true })).toBe(true);
    expect(shouldCountWrong({ outcome: 'wrong', countWrong: false })).toBe(false);
    expect(shouldCountWrong({ outcome: 'correct', countWrong: true })).toBe(false);
    expect(shouldCountWrong(null)).toBe(false);
  });
});
