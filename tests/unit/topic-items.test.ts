import { describe, expect, it, vi } from 'vitest';
import { resolveTopicItems } from '../../src/app/game/topic-items';
import type { TopicEntryPlan } from '../../src/app/game/topic-plan';

function plan(overrides: Partial<TopicEntryPlan> = {}): TopicEntryPlan {
  return {
    isMath: false,
    lang: 'zh',
    key: 'words',
    id: 'zh-words',
    isPairRelationTopic: false,
    pairRelation: 'antonym',
    sourceKey: 'words',
    metaLang: 'zh',
    metaKey: 'words',
    levelNum: 1,
    random: false,
    totalLevels: 3,
    playMode: null,
    mode: null,
    pairMode: null,
    ...overrides
  };
}

describe('resolveTopicItems', () => {
  it('builds math pool via buildPool for normal levels', async () => {
    const gen = { buildPool: vi.fn(() => [{ q: '1+1' }]) };
    const result = await resolveTopicItems({
      topic: { playType: 'math' },
      plan: plan({ isMath: true, random: false, levelNum: 2, totalLevels: 5 }),
      level: { manifestLevel: 2 },
      repo: {},
      math: {},
      mathGen: gen,
      progress: {},
      isCurrentRequest: () => true
    });
    expect(result).toEqual({ ok: true, items: [{ q: '1+1' }] });
    expect(gen.buildPool).toHaveBeenCalledWith(2, 5, 24);
  });

  it('uses mulTablePool for multiplication mode (random uses full table)', async () => {
    const gen = { buildMulTablePool: vi.fn(() => [{ q: '2x3' }]) };
    const result = await resolveTopicItems({
      topic: { mulTableMode: true },
      plan: plan({ isMath: true, random: true, levelNum: 0 }),
      level: { random: true },
      repo: {},
      math: {},
      mathGen: gen,
      progress: {},
      isCurrentRequest: () => true
    });
    expect(result.ok).toBe(true);
    expect(gen.buildMulTablePool).toHaveBeenCalledWith(24, 0);
  });

  it('reuses saved daily math questions for the same day', async () => {
    const gen = { buildPool: vi.fn(() => [{ q: 'new' }]) };
    const progress = {
      getMathDaily: vi.fn(() => ({ questions: [{ q: 'saved' }] })),
      saveMathDaily: vi.fn()
    };
    const result = await resolveTopicItems({
      topic: { dailyMode: true },
      plan: plan({ isMath: true }),
      level: null,
      repo: {},
      math: { todayKey: () => '2026-12-17' },
      mathGen: gen,
      progress,
      isCurrentRequest: () => true
    });
    expect(result).toEqual({ ok: true, items: [{ q: 'saved' }] });
    expect(gen.buildPool).not.toHaveBeenCalled();
    expect(progress.saveMathDaily).not.toHaveBeenCalled();
  });

  it('builds review pool from stored wrong answers', async () => {
    const gen = { buildReviewPool: vi.fn((records: any[]) => records.map(r => ({ q: r.id }))) };
    const progress = { getMathReview: vi.fn(() => [{ id: 'm1' }, { id: 'm2' }]) };
    const result = await resolveTopicItems({
      topic: { reviewMode: true },
      plan: plan({ isMath: true }),
      level: null,
      repo: {},
      math: {},
      mathGen: gen,
      progress,
      isCurrentRequest: () => true
    });
    expect(result).toEqual({ ok: true, items: [{ q: 'm1' }, { q: 'm2' }] });
  });

  it('loads a specific non-math level from the repository', async () => {
    const repo = { level: vi.fn(async () => ({ items: [{ text: 'loaded' }] })), range: vi.fn() };
    const result = await resolveTopicItems({
      topic: { items: [{ text: 'seed' }] },
      plan: plan({ isMath: false, lang: 'zh', sourceKey: 'words', levelNum: 2, random: false }),
      level: { manifestLevel: 2 },
      repo,
      math: {},
      mathGen: {},
      progress: {},
      isCurrentRequest: () => true
    });
    expect(repo.level).toHaveBeenCalledWith('zh', 'words', 2);
    expect(result).toEqual({ ok: true, items: [{ text: 'loaded' }] });
  });

  it('returns cancelled when a non-math request becomes stale after loading', async () => {
    let current = true;
    const repo = {
      level: vi.fn(async () => {
        current = false; // simulates a newer request winning while awaiting
        return { items: [{ text: 'late' }] };
      })
    };
    const result = await resolveTopicItems({
      topic: { items: [{ text: 'seed' }] },
      plan: plan({ isMath: false }),
      level: { manifestLevel: 1 },
      repo,
      math: {},
      mathGen: {},
      progress: {},
      isCurrentRequest: () => current
    });
    expect(result).toEqual({ ok: false, reason: 'superseded-while-loading' });
  });

  it('falls back to topic items when repo load fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const repo = { level: vi.fn(async () => { throw new Error('boom'); }) };
    const result = await resolveTopicItems({
      topic: { items: [{ text: 'seed' }] },
      plan: plan({ isMath: false }),
      level: { manifestLevel: 1 },
      repo,
      math: {},
      mathGen: {},
      progress: {},
      isCurrentRequest: () => true
    });
    expect(result).toEqual({ ok: true, items: [{ text: 'seed' }] });
    warn.mockRestore();
  });

  it('keeps explicit custom items when no level/random/forceLoad is requested', async () => {
    const repo = { level: vi.fn(), range: vi.fn() };
    const result = await resolveTopicItems({
      topic: { items: [{ text: 'custom' }] },
      plan: plan({ isMath: false, random: false }),
      level: null,
      repo,
      math: {},
      mathGen: {},
      progress: {},
      isCurrentRequest: () => true
    });
    expect(repo.level).not.toHaveBeenCalled();
    expect(repo.range).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, items: [{ text: 'custom' }] });
  });
});
