import { describe, expect, it } from 'vitest';
import { resolveSkinPolicy } from '../../src/app/game/spawn-policy';

describe('spawn-policy', () => {
  it('returns safe defaults for empty input', () => {
    expect(resolveSkinPolicy(null)).toEqual({
      motion: '',
      downFlow: false,
      scatter: false,
      decor: { rain: null, floor: null }
    });
  });

  it('normalizes motion/flow/scatter flags', () => {
    const p = resolveSkinPolicy({ motion: 'float', spawnPolicy: { flow: 'down', scatter: true } });
    expect(p.motion).toBe('float');
    expect(p.downFlow).toBe(true);
    expect(p.scatter).toBe(true);
  });

  it('normalizes rain decor with defaults', () => {
    const p = resolveSkinPolicy({ decor: { rain: {} } });
    expect(p.decor.rain).toEqual({ type: 'snow', count: 14 });
  });

  it('keeps floor only when items exist', () => {
    expect(resolveSkinPolicy({ decor: { floor: { items: [], motion: 'sway' } } }).decor.floor).toBeNull();
    expect(resolveSkinPolicy({ decor: { floor: { items: ['a'], motion: 'drift' } } }).decor.floor)
      .toEqual({ items: ['a'], motion: 'drift' });
  });
});
