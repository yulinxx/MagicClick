import { describe, expect, it } from 'vitest';
import { createLevelSelection } from '../../src/app/game/level-selection';

describe('level-selection', () => {
  it('get/set/clear works', () => {
    const ls = createLevelSelection();
    expect(ls.get()).toBeNull();
    ls.set('L1');
    expect(ls.get()).toBe('L1');
    ls.clear();
    expect(ls.get()).toBeNull();
  });
});
