import { describe, expect, it, vi } from 'vitest';
import { pickNewTargetFlow } from '../../src/app/game/target-flow';

function createHarness(overrides: Record<string, any> = {}) {
  const items = overrides.items || [{ text: 'A' }, { text: 'B' }, { text: 'C' }];
  const values: Record<string, any> = {
    gameActive: true,
    paused: false,
    correctOnce: 0,
    currentTopic: { id: 'zh-words', items },
    targetPool: overrides.targetPool || [...items],
    currentTarget: null,
    language: 'zh',
    fighterMode: false,
    ...overrides.values
  };
  let recentTexts: string[] = overrides.recentTexts || [];
  let currentTarget = overrides.currentTarget || null;
  const caps: Record<string, any> = overrides.caps || {
    spawn: { requestRefill: true },
    speech: {}
  };
  const spies = {
    shuffle: vi.fn((arr: any[]) => arr),
    updateBuildHints: vi.fn(),
    expireOldChoices: vi.fn(),
    initForTarget: vi.fn(),
    expireCurrentChoices: vi.fn(),
    promoteCurrentNeed: vi.fn(),
    requestRefill: vi.fn(),
    rushStart: vi.fn(),
    renderBatch: vi.fn(),
    disableFighter: vi.fn(),
    showHint: vi.fn(),
    updateGameDisplay: vi.fn(),
    speakIdiom: vi.fn(),
    emit: vi.fn(),
    endGame: vi.fn(),
    exitForEmptyQuestions: vi.fn(),
    setLocked: vi.fn(),
    updateTargetDisplay: vi.fn(),
    showSkipButton: vi.fn(),
    replayTarget: vi.fn(),
    runWhenActive: vi.fn((fn: () => void) => fn())
  };
  const state = {
    get: (key: string) => values[key],
    set: (key: string, value: any) => { values[key] = value; }
  };
  const ctx = {
    state,
    utils: { shuffle: spies.shuffle },
    utilsGame: { updateBuildHints: spies.updateBuildHints },
    math: { expireOldChoices: spies.expireOldChoices },
    modes: {
      initForTarget: spies.initForTarget,
      displayTextFor: (target: any) => target && target.text
    },
    spawn: {
      expireCurrentChoices: spies.expireCurrentChoices,
      promoteCurrentNeed: spies.promoteCurrentNeed,
      requestRefill: spies.requestRefill
    },
    rushTimer: { start: spies.rushStart },
    staticLayout: { renderBatch: spies.renderBatch },
    teardown: { disableFighter: spies.disableFighter },
    hints: { showHint: spies.showHint },
    ui: { updateGameDisplay: spies.updateGameDisplay },
    audio: { speakIdiom: spies.speakIdiom },
    events: { EVENTS: { TARGET_CHANGE: 'target:change' }, emit: spies.emit },
    currentTargetTotal: () => overrides.total ?? 10,
    endGame: spies.endGame,
    exitForEmptyQuestions: spies.exitForEmptyQuestions,
    isStaticRunner: () => Boolean(overrides.staticMode),
    currentCapabilities: (namespace: string) => caps[namespace] || {},
    getRecentTexts: () => recentTexts,
    setRecentTexts: (texts: string[]) => { recentTexts = texts; },
    getCurrentTarget: () => currentTarget,
    setCurrentTarget: (target: any) => { currentTarget = target; },
    setLocked: spies.setLocked,
    updateTargetDisplay: spies.updateTargetDisplay,
    showSkipButton: spies.showSkipButton,
    replayTarget: spies.replayTarget,
    runWhenActive: spies.runWhenActive,
    currentPoemLineText: () => overrides.poemLine ?? null
  };
  return { ctx, values, spies, getRecentTexts: () => recentTexts, getCurrentTarget: () => currentTarget };
}

describe('target-flow pickNewTargetFlow', () => {
  it('does nothing while the game is inactive or paused', () => {
    const inactive = createHarness({ values: { gameActive: false } });
    pickNewTargetFlow(inactive.ctx as any);
    expect(inactive.spies.initForTarget).not.toHaveBeenCalled();

    const paused = createHarness({ values: { paused: true } });
    pickNewTargetFlow(paused.ctx as any);
    expect(paused.spies.initForTarget).not.toHaveBeenCalled();
  });

  it('ends the game when the target count is reached', () => {
    const { ctx, spies } = createHarness({ values: { correctOnce: 10 }, total: 10 });
    pickNewTargetFlow(ctx as any);
    expect(spies.endGame).toHaveBeenCalledOnce();
    expect(spies.initForTarget).not.toHaveBeenCalled();
  });

  it('exits when the topic has no questions', () => {
    const { ctx, spies } = createHarness({ items: [], values: { currentTopic: { id: 'zh-empty', items: [] } } });
    pickNewTargetFlow(ctx as any);
    expect(spies.exitForEmptyQuestions).toHaveBeenCalledOnce();
    expect(spies.initForTarget).not.toHaveBeenCalled();
  });

  it('picks a target, updates state, and runs the dynamic branch', () => {
    const harness = createHarness();
    pickNewTargetFlow(harness.ctx as any);

    expect(harness.getCurrentTarget()).toEqual({ text: 'A' });
    expect(harness.values.currentTarget).toEqual({ text: 'A' });
    expect(harness.values.targetPool).toEqual([{ text: 'B' }, { text: 'C' }]);
    expect(harness.getRecentTexts()).toEqual(['A']);
    expect(harness.spies.setLocked).toHaveBeenCalledWith(false);
    expect(harness.spies.initForTarget).toHaveBeenCalledWith({ text: 'A' }, harness.values.currentTopic);
    expect(harness.spies.expireCurrentChoices).toHaveBeenCalledOnce();
    expect(harness.spies.promoteCurrentNeed).toHaveBeenCalledOnce();
    expect(harness.spies.rushStart).toHaveBeenCalledOnce();
    expect(harness.spies.updateTargetDisplay).toHaveBeenCalledOnce();
    expect(harness.spies.updateBuildHints).toHaveBeenCalledOnce();
    expect(harness.spies.showSkipButton).toHaveBeenCalledOnce();
    expect(harness.spies.requestRefill).toHaveBeenCalledOnce();
    expect(harness.spies.renderBatch).not.toHaveBeenCalled();
    expect(harness.spies.showHint).toHaveBeenCalledOnce();
    expect(harness.spies.updateGameDisplay).toHaveBeenCalledOnce();
    expect(harness.spies.runWhenActive).toHaveBeenCalledOnce();
    expect(harness.spies.replayTarget).toHaveBeenCalledOnce();
    expect(harness.spies.emit).toHaveBeenCalledWith('target:change', { text: 'A' });
  });

  it('uses the static branch and disables fighter input', () => {
    const harness = createHarness({
      staticMode: true,
      values: { fighterMode: true },
      caps: { spawn: { keepPreviousChoices: true, requestRefill: true }, speech: {} }
    });
    pickNewTargetFlow(harness.ctx as any);

    expect(harness.spies.expireCurrentChoices).not.toHaveBeenCalled();
    expect(harness.values.fighterMode).toBe(false);
    expect(harness.spies.disableFighter).toHaveBeenCalledOnce();
    expect(harness.spies.renderBatch).toHaveBeenCalledOnce();
    expect(harness.spies.requestRefill).not.toHaveBeenCalled();
  });

  it('speaks the current poem line for idiom speech modes', () => {
    const harness = createHarness({
      poemLine: '床前明月光',
      caps: { spawn: {}, speech: { beforeNext: 'idiom' } }
    });
    pickNewTargetFlow(harness.ctx as any);

    expect(harness.spies.speakIdiom).toHaveBeenCalledWith('床前明月光', 'zh-CN');
    expect(harness.spies.replayTarget).not.toHaveBeenCalled();
  });
});
