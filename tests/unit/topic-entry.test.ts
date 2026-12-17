import { describe, expect, it, vi } from 'vitest';
import { finalizeTopicEntry } from '../../src/app/game/topic-entry';

function makeSession(current = true) {
  return {
    isCurrentRequest: vi.fn(() => current),
    markPhase: vi.fn()
  };
}

function makeState() {
  const values: Record<string, any> = {};
  return {
    values,
    state: {
      set: vi.fn((k: string, v: any) => { values[k] = v; }),
      applyScales: vi.fn()
    }
  };
}

const topic = { id: 'zh-words', key: 'words' };
const level = { manifestLevel: 2, levelId: 'zh-words-lv2' };
const plan = {
  isMath: false, lang: 'zh', key: 'words', id: 'zh-words',
  isPairRelationTopic: false, pairRelation: 'antonym', sourceKey: 'words',
  metaLang: 'zh', metaKey: 'words', levelNum: 2, random: false,
  totalLevels: 5, playMode: null, mode: null, pairMode: null
} as any;

describe('finalizeTopicEntry', () => {
  it('marks stale requests cancelled before start', () => {
    const session = makeSession(false);
    const { state } = makeState();
    const startGame = vi.fn(() => true);
    const levelSelection = { set: vi.fn() };
    const trace = { id: 1 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 1,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [{ text: 'A' }],
      state,
      levelSelection,
      startGame
    });
    expect(ok).toBe(false);
    expect(session.markPhase).toHaveBeenCalledWith(trace, 'cancelled', 'superseded-before-start');
    expect(startGame).not.toHaveBeenCalled();
    expect(state.set).not.toHaveBeenCalled();
  });

  it('stores next topic, marks starting, and returns started=true', () => {
    const session = makeSession(true);
    const { state, values } = makeState();
    const startGame = vi.fn(() => true);
    const levelSelection = { set: vi.fn() };
    const trace = { id: 2 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 2,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [{ text: 'A' }],
      state,
      levelSelection,
      startGame
    });
    expect(ok).toBe(true);
    expect(values.currentTopic).toMatchObject({ id: 'zh-words', key: 'words', lang: 'zh', level: 2, items: [{ text: 'A' }] });
    expect(values.language).toBe('zh');
    expect(levelSelection.set).toHaveBeenCalledWith('zh-words-lv2');
    expect(state.applyScales).toHaveBeenCalledOnce();
    expect(session.markPhase.mock.calls).toEqual([
      [trace, 'starting'],
      [trace, 'started', null]
    ]);
  });

  it('marks start-exited when startGame rejects', () => {
    const session = makeSession(true);
    const { state } = makeState();
    const startGame = vi.fn(() => false);
    const trace = { id: 3 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 3,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [],
      state,
      levelSelection: null,
      startGame
    });
    expect(ok).toBe(false);
    expect(session.markPhase.mock.calls).toEqual([
      [trace, 'starting'],
      [trace, 'start-exited', 'start-rejected']
    ]);
  });
});
