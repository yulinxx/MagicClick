import { describe, expect, it } from 'vitest';
import {
  buildNextTopic,
  computeSelectionId,
  planTopicEntry
} from '../../src/app/game/topic-plan';

const utils = {
  langFromId: (id: string) => (id ? id.split('-')[0] : null),
  keyFromId: (id: string, lang: string) => (id ? id.slice(lang.length + 1) : '')
};

function repoWith(meta: Record<string, any> = {}) {
  return {
    topicMeta: (lang: string, key: string) => meta[`${lang}/${key}`] || null
  };
}

describe('planTopicEntry', () => {
  it('derives identity, key and default level for a plain topic', () => {
    const plan = planTopicEntry({
      topic: { id: 'zh-words' },
      level: null,
      utils,
      repo: repoWith()
    });
    expect(plan).toMatchObject({
      isMath: false,
      lang: 'zh',
      key: 'words',
      id: 'zh-words',
      levelNum: 1,
      random: false,
      totalLevels: 1,
      sourceKey: 'words'
    });
  });

  it('switches the antonym entry between synonym and antonym banks', () => {
    const plan = planTopicEntry({
      topic: { id: 'zh-antonyms' },
      level: null,
      pairRelation: 'synonym',
      utils,
      repo: repoWith({ 'zh/synonyms': { totalLevels: 3 } })
    });
    expect(plan.isPairRelationTopic).toBe(true);
    expect(plan.pairRelation).toBe('synonym');
    expect(plan.sourceKey).toBe('synonyms');
    expect(plan.mode).toBe('synonym');
    expect(plan.pairMode).toBe('synonym');
    expect(plan.totalLevels).toBe(3);
  });

  it('borrows zh/numbers metadata for math and clamps its level range', () => {
    const plan = planTopicEntry({
      topic: { id: 'math-add', playType: 'math', key: 'numbers' },
      level: { manifestLevel: 99 },
      utils,
      repo: repoWith({ 'zh/numbers': { totalLevels: 5 } })
    });
    expect(plan.isMath).toBe(true);
    expect(plan.metaLang).toBe('zh');
    expect(plan.metaKey).toBe('numbers');
    expect(plan.totalLevels).toBe(5);
    expect(plan.levelNum).toBe(5);
  });

  it('marks random levels as level 0 and keeps math total from mathLevels', () => {
    const plan = planTopicEntry({
      topic: { id: 'math-mul', playType: 'math', mulTableMode: true, mathLevels: [1, 2, 3] },
      level: { random: true },
      utils,
      repo: repoWith()
    });
    expect(plan.random).toBe(true);
    expect(plan.levelNum).toBe(0);
    expect(plan.totalLevels).toBe(3);
  });
});

describe('buildNextTopic', () => {
  it('applies plan fields and preserves topic extras', () => {
    const plan = planTopicEntry({
      topic: { id: 'zh-words', title: '词语' },
      level: { manifestLevel: 2 },
      utils,
      repo: repoWith({ 'zh/words': { totalLevels: 4, playMode: 'match' } })
    });
    const next = buildNextTopic({ id: 'zh-words', title: '词语' }, plan, [{ text: 'A' }]);
    expect(next).toMatchObject({
      id: 'zh-words',
      key: 'words',
      lang: 'zh',
      title: '词语',
      items: [{ text: 'A' }],
      level: 2,
      manifestLevel: 2,
      totalLevels: 4,
      random: false,
      playMode: 'match'
    });
    expect(next.generator).toBeUndefined();
  });

  it('marks math topics with generator/type/playType', () => {
    const plan = planTopicEntry({
      topic: { id: 'math-add', playType: 'math', key: 'numbers' },
      level: null,
      utils,
      repo: repoWith()
    });
    const next = buildNextTopic({ id: 'math-add' }, plan, []);
    expect(next.lang).toBe('math');
    expect(next.generator).toBe('math');
    expect(next.type).toBe('math');
    expect(next.playType).toBe('math');
  });
});

describe('computeSelectionId', () => {
  it('uses the random suffix for random levels', () => {
    const plan = planTopicEntry({
      topic: { id: 'zh-words' },
      level: { random: true },
      utils,
      repo: repoWith()
    });
    expect(computeSelectionId(plan, { random: true })).toBe('zh-words-lv0-random');
  });

  it('prefers an explicit levelId and otherwise derives one from the level number', () => {
    const plan = planTopicEntry({
      topic: { id: 'zh-words' },
      level: { manifestLevel: 3 },
      utils,
      repo: repoWith()
    });
    expect(computeSelectionId(plan, { levelId: 'custom' })).toBe('custom');
    expect(computeSelectionId(plan, {})).toBe('zh-words-lv3');
  });
});
