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
  it('falls back to random from allowed skins', () => {
    const skins = [{ id: 'x' }, { id: 'y' }];
    const res = pickSkinForRound({ skins, randPick: (arr) => arr[0] });
    expect(['x','y']).toContain(res?.id);
  });
  it('respects kidUnsafeIds by preferring safe pool when available', () => {
    const skins = [{ id: 'gloom-forest' }, { id: 'safe1' }];
    const res = pickSkinForRound({ skins, randPick: (arr) => arr[0], kidUnsafeIds: new Set(['gloom-forest']) });
    expect(res?.id).toBe('safe1');
  });
});
