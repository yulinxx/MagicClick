import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../../src/domain/gameplay/registry';
import { verdict, type Gameplay } from '../../../src/domain/gameplay/contract';

function makeGameplay(partial: Partial<Gameplay> & Pick<Gameplay, 'id' | 'family'>): Gameplay {
  return {
    label: partial.id,
    priority: 0,
    interaction: 'tap',
    supports: () => false,
    startRound: () => ({ prompt: null }),
    present: (round) => ({ items: [], prompt: round.prompt }),
    prompt: () => null,
    pickSpawn: () => null,
    accept: () => verdict('ignore'),
    ...partial,
  } as Gameplay;
}

describe('GameplayRegistry', () => {
  it('rejects duplicate ids', () => {
    const reg = createRegistry();
    reg.register(makeGameplay({ id: 'find', family: 'find', supports: () => true }));
    expect(() => reg.register(makeGameplay({ id: 'find', family: 'find2' }))).toThrow(/Duplicate gameplay id/);
  });

  it('resolves by priority then registration order', () => {
    const reg = createRegistry();
    reg.register(makeGameplay({ id: 'find', family: 'find', priority: 0, supports: () => true }));
    reg.register(makeGameplay({ id: 'special', family: 'special', priority: 10, supports: (topic) => topic.id === 't1' }));
    reg.register(makeGameplay({ id: 'other', family: 'other', priority: 5, supports: () => true }));

    const picked = reg.resolve({ id: 't1' } as any, { settings: {} });
    expect(picked.id).toBe('special');

    const fallback = reg.resolve({ id: 't2' } as any, { settings: {} });
    expect(fallback.id).toBe('other');
  });

  it('treats supports() exception as not supported', () => {
    const reg = createRegistry();
    reg.register(makeGameplay({ id: 'broken', family: 'broken', priority: 100, supports: () => { throw new Error('boom'); } }));
    reg.register(makeGameplay({ id: 'find', family: 'find', priority: 0, supports: () => true }));

    const picked = reg.resolve({ id: 'x' } as any, { settings: {} });
    expect(picked.id).toBe('find');
  });

  it('falls back to find when nothing matches', () => {
    const reg = createRegistry();
    reg.register(makeGameplay({ id: 'nope', family: 'nope', priority: 10, supports: () => false }));
    reg.register(makeGameplay({ id: 'find', family: 'find', priority: 0, supports: () => true }));

    const picked = reg.resolve({ id: 'unknown' } as any, { settings: {} });
    expect(picked.id).toBe('find');
  });
});
