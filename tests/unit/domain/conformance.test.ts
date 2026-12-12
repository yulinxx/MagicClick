import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../src/domain/gameplay';

describe('gameplay conformance', () => {
  it('all registered gameplays expose required contract', () => {
    const all = defaultRegistry.all();
    expect(all.length).toBeGreaterThan(0);
    for (const g of all) {
      expect(typeof g.id).toBe('string');
      expect(typeof g.family).toBe('string');
      expect(typeof g.label).toBe('string');
      expect(typeof g.priority).toBe('number');
      expect(['tap', 'slot', 'panel']).toContain(g.interaction);
      expect(typeof g.supports).toBe('function');
      expect(typeof g.startRound).toBe('function');
      expect(typeof g.present).toBe('function');
      expect(typeof g.prompt).toBe('function');
      expect(typeof g.pickSpawn).toBe('function');
      expect(typeof g.accept).toBe('function');

      const round = g.startRound({ shared: { topic: { id: 't', items: [] }, target: null, items: [], screenTexts: [], missCount: 0 }, randomPick: () => undefined } as any);
      const prompt = g.prompt(round as any);
      if (prompt != null) {
        expect(typeof prompt.text).toBe('string');
      }
      const presentation = g.present(round as any, { topic: { id: 't', items: [] }, target: null, items: [], screenTexts: [], missCount: 0 } as any);
      expect(Array.isArray(presentation.items)).toBe(true);
    }
  });

  it('find is registered as fallback', () => {
    expect(defaultRegistry.byId('find')?.id).toBe('find');
  });
});
