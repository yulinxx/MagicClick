import { describe, expect, it, vi } from 'vitest';
import { runEndGame } from '../../src/app/game/end-flow';

function createHarness(overrides: Record<string, any> = {}) {
  const values: Record<string, any> = {
    currentTopic: { id: 'zh-words', items: [{ text: '爸爸' }] },
    correctOnce: 10,
    passRate: 0.9,
    skipCount: 1,
    currentLevelId: 'zh-words-lv1',
    coins: 30,
    maxStreak: 4,
    paused: true,
    ...overrides.values
  };
  const elements: Record<string, any> = {};
  for (const id of ['end-title', 'end-detail', 'end-score', 'end-coins', 'end-streak', 'end-stars']) {
    elements[id] = { textContent: '', id, className: '' };
  }
  elements['end-screen'] = {
    classList: { remove: vi.fn() },
    appendChild: vi.fn()
  };
  const state = {
    get: (key: string) => values[key],
    set: (key: string, value: any) => { values[key] = value; }
  };
  const calls = {
    exitForEmptyQuestions: vi.fn(),
    newSession: vi.fn(),
    clearCurrentTarget: vi.fn(),
    lock: vi.fn(),
    playSound: vi.fn(),
    recordResult: vi.fn(),
    stopGameSurface: vi.fn(),
    hideSkipButton: vi.fn(),
    hideOverlays: vi.fn(),
    rushClear: vi.fn(),
    mathEndSession: vi.fn(),
    emit: vi.fn()
  };
  const ctx = {
    state,
    config: {
      PASS_RATE: 0.9,
      STAR_RULES: [
        { minPercent: 100, stars: 3 },
        { minPercent: 80, stars: 2 },
        { minPercent: 60, stars: 1 }
      ]
    },
    utils: { $: (id: string) => elements[id] || null },
    audio: { playSound: calls.playSound },
    progress: { recordResult: calls.recordResult },
    math: { endSession: calls.mathEndSession },
    events: { EVENTS: { GAME_END: 'game:end' }, emit: calls.emit },
    teardown: {
      stopGameSurface: calls.stopGameSurface,
      hideSkipButton: calls.hideSkipButton,
      hideOverlays: calls.hideOverlays
    },
    rushTimer: { clear: calls.rushClear },
    roundEndCalc: undefined,
    exitForEmptyQuestions: calls.exitForEmptyQuestions,
    newSession: calls.newSession,
    currentTargetTotal: () => 10,
    getWrongClicks: () => 0,
    clearCurrentTarget: calls.clearCurrentTarget,
    lock: calls.lock
  };
  return { ctx, values, elements, calls };
}

describe('end-flow runEndGame', () => {
  it('computes result, updates end screen, records progress and emits event', () => {
    const { ctx, values, elements, calls } = createHarness();

    runEndGame(ctx as any);

    expect(values.gameActive).toBe(false);
    expect(values.fighterMode).toBe(false);
    expect(values.paused).toBe(false);
    expect(calls.rushClear).toHaveBeenCalledOnce();
    expect(calls.newSession).toHaveBeenCalledOnce();
    expect(calls.stopGameSurface).toHaveBeenCalledOnce();
    expect(calls.clearCurrentTarget).toHaveBeenCalledOnce();
    expect(calls.lock).toHaveBeenCalledOnce();
    expect(calls.hideSkipButton).toHaveBeenCalledOnce();
    expect(calls.hideOverlays).toHaveBeenCalledWith(['pause-screen', 'settings-panel']);
    expect(calls.playSound).toHaveBeenCalledWith('classic', 'levelUp');
    expect(calls.recordResult).toHaveBeenCalledWith('zh-words-lv1', {
      percent: 100,
      pass: true,
      correctOnce: 10,
      total: 10,
      bestScore: 100
    });
    expect(elements['end-title'].textContent).toContain('全部答对');
    expect(elements['end-detail'].textContent).toBe('答对 10 / 10 题，跳过 1 次');
    expect(elements['end-stars'].textContent).toBe('★★★');
    expect(elements['end-score'].textContent).toBe('100 / 100');
    expect(elements['end-coins'].textContent).toBe(30);
    expect(elements['end-streak'].textContent).toBe(4);
    expect(elements['end-screen'].classList.remove).toHaveBeenCalledWith('hidden');
    expect(calls.mathEndSession).toHaveBeenCalledWith({
      percent: 100,
      pass: true,
      done: 10,
      total: 10,
      stars: 3,
      accuracy: 1,
      wrongClicks: 0
    });
    expect(calls.emit).toHaveBeenCalledWith('game:end', {
      percent: 100,
      pass: true,
      done: 10,
      total: 10,
      stars: 3,
      accuracy: 1,
      wrongClicks: 0
    });
  });

  it('exits empty unanswered sessions without touching game state', () => {
    const { ctx, values, calls } = createHarness({
      values: { currentTopic: { id: 'zh-empty', items: [] }, correctOnce: 0 }
    });
    values.gameActive = true;

    runEndGame(ctx as any);

    expect(calls.exitForEmptyQuestions).toHaveBeenCalledOnce();
    expect(values.gameActive).toBe(true);
    expect(calls.recordResult).not.toHaveBeenCalled();
    expect(calls.emit).not.toHaveBeenCalled();
  });

  it('uses injected roundEndCalc implementation when provided', () => {
    const { ctx, calls } = createHarness({
      values: { currentTopic: { id: 'zh-words', items: [{ text: '爸爸' }] }, correctOnce: 0 }
    });
    ctx.roundEndCalc = {
      computeRoundResult: () => ({
        done: 0, total: 10, wrongClicks: 0, skipped: 0,
        attempts: 0, accuracy: 1, percent: 0, pass: false, stars: 0
      }),
      buildEndScreenText: () => ({ title: '自定义标题', detail: '自定义详情' })
    } as any;

    runEndGame(ctx as any);

    expect(calls.playSound).not.toHaveBeenCalled();
    expect(calls.emit).toHaveBeenCalledWith('game:end', expect.objectContaining({ percent: 0, pass: false }));
  });
});
