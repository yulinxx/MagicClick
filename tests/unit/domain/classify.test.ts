import { describe, expect, it } from 'vitest';
import { classifyTopic, type TopicKind } from '../../../src/domain/gameplay/resolve';

describe('classifyTopic — 主题语义分类唯一入口', () => {
  const cases: Array<[string, any, TopicKind]> = [
    ['数学', { id: 'math', generator: 'math' }, 'math'],
    ['拼词语', { id: 'zh-word-pairs', type: 'word-pair' }, 'pair-word'],
    ['对话', { id: 'en-dialogue', playType: 'dialogue' }, 'dialogue'],
    ['配对', { id: 'zh-antonyms', type: 'pair' }, 'match'],
    ['中文词语（有序）', { id: 'zh-words', type: 'word', items: [{ text: '朋友' }] }, 'ordered'],
    ['英文句子（有序）', { id: 'en-sentences', type: 'sentence', lang: 'en' }, 'ordered'],
    ['普通认读', { id: 'zh-chars', type: 'char', items: [{ text: '山' }] }, 'find']
  ];

  for (const [name, topic, expected] of cases) {
    it(name, () => {
      expect(classifyTopic(topic, topic.lang)).toBe(expected);
    });
  }

  it('空主题归入 find，且不会抛错', () => {
    expect(classifyTopic(null)).toBe('find');
  });
});
