import { describe, expect, it } from 'vitest';
import { pickSkinForRound } from '../../src/app/game/skin-picker';

describe('skin-picker', () => {
  it('picks level skin when specified', () => {
    const skins = [{ id: 'a' }, { id: 'b' }];
    const res = pickSkinForRound({ skins, levelSkinId: 'b' });
    expect(res?.id).toBe('b');
  });
  it('returns null if no skins', () => {
    const res = pickSkinForRound({ skins: [] });
    expect(res).toBeNull();
  });
});
