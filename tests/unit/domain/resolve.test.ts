import { describe, expect, it } from 'vitest';
import { resolveGameplayId, isOrderedTopic, variantAllowed, normalizeVariantPref } from '../../../src/domain/gameplay/resolve';

describe('resolveGameplayId', () => {
  it('resolves dedicated modes', () => {
    expect(resolveGameplayId({ id: 'x', type: 'word-pair', playType: 'word-pair' } as any, { settings: {} })).toBe('pair-word');
    expect(resolveGameplayId({ id: 'x', generator: 'math', type: 'math' } as any, { settings: {} })).toBe('math');
    expect(resolveGameplayId({ id: 'x', type: 'dialogue', playType: 'dialogue' } as any, { settings: {} })).toBe('dialogue');
  });

  it('resolves static order/find by settings', () => {
    const phrase = { id: 'zh-phrases', lang: 'zh', type: 'phrase', items: [{ text: '你好' }] } as any;
    expect(resolveGameplayId(phrase, { settings: { orderedStyle: 'tap', playStyle: 'dynamic' } })).toBe('static-order');
    expect(resolveGameplayId(phrase, { settings: { orderedStyle: 'dynamic', playStyle: 'dynamic' } })).toBe('build');

    const chars = { id: 'zh-chars', lang: 'zh', type: 'char', items: [{ text: '大' }] } as any;
    expect(resolveGameplayId(chars, { settings: { playStyle: 'static' } })).toBe('static-find');
    expect(resolveGameplayId(chars, { settings: { playStyle: 'dynamic' } })).toBe('find');
  });

  it('resolves variants with gating rules', () => {
    const topic = { id: 'zh-chars', lang: 'zh', type: 'char' } as any;
    expect(resolveGameplayId(topic, { settings: { playVariant: 'odd' } })).toBe('odd');
    expect(resolveGameplayId(topic, { settings: { playVariant: 'random' }, sessionVariantId: 'rush' })).toBe('rush');
    expect(resolveGameplayId({ id: 'zh-pinyin', lang: 'zh', type: 'char' } as any, { settings: { playVariant: 'odd' } })).toBe('find');
  });
});

describe('resolve helpers', () => {
  it('detects ordered topics', () => {
    expect(isOrderedTopic({ type: 'phrase', lang: 'zh', items: [] } as any, 'zh')).toBe(true);
    expect(isOrderedTopic({ type: 'word', lang: 'zh', items: [{ text: '你好' }] } as any, 'zh')).toBe(true);
    expect(isOrderedTopic({ type: 'word', lang: 'zh', items: [{ text: '你' }] } as any, 'zh')).toBe(false);
    expect(isOrderedTopic({ type: 'sentence', lang: 'en', items: [] } as any, 'zh')).toBe(false);
    expect(isOrderedTopic({ type: 'sentence', lang: 'zh', items: [] } as any, 'en')).toBe(true);
    expect(isOrderedTopic({ type: 'sentence', lang: 'zh', playMode: 'static-order' } as any, 'zh')).toBe(true);
  });

  it('normalizes variant prefs', () => {
    expect(normalizeVariantPref('odd')).toBe('odd');
    expect(normalizeVariantPref('random')).toBe('random');
    expect(normalizeVariantPref('off')).toBe('off');
    expect(normalizeVariantPref('bad')).toBe('find');
  });

  it('applies variantAllowed denylist', () => {
    expect(variantAllowed({ id: 'en-words' } as any)).toBe(false);
    expect(variantAllowed({ id: 'zh-chars' } as any)).toBe(true);
  });
});
