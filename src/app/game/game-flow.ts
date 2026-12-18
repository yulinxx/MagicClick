export function runStartGame(ctx: {
  App: any;
  state: any;
  config: any;
  utils: any;
  events: any;
  spawn: any;
  effects: any;
  audio: any;
  ui: any;
  modes: any;
  utilsGame: any;
  teardown: any;
  rushTimer: any;
  hints: any;
  hud: any;
  orderedRound: any;
  fighter: any;
  math: any;
  gameFonts: any;
  skinPicker: any;
  startPrep: any;
  access: any;
  roundConfig: any;
  topicSessionInvalidate: (reason: string) => void;
  getSelectedLevelId: () => string | null;
  setSelectedLevelId: (id: string | null) => void;
  newSession: () => void;
  exitForEmptyQuestions: () => void;
  applySkin: (skin: any) => void;
  isStaticRunner: () => boolean;
  currentCapabilities: (ns: string) => any;
  pickNewTarget: () => void;
  updateTargetDisplay: () => void;
  showSkipButton: () => void;
  runWhenActive: (fn: () => void, delay?: number) => unknown;
  replayTarget: () => void;
}): boolean {
  const {
    state, config, utils, events, spawn, audio, ui, modes,
    teardown, rushTimer, hud,
    orderedRound, fighter, math, gameFonts, skinPicker, startPrep, access, roundConfig,
    topicSessionInvalidate, newSession, exitForEmptyQuestions, applySkin,
    isStaticRunner, pickNewTarget
  } = ctx;

  if (topicSessionInvalidate) topicSessionInvalidate('start-game');
  rushTimer.clear();
  teardown.stopGameSurface({ transientSelector: '.missile', hintHidden: true });
  newSession();
  ui.cancelSettingsPause?.();

  const _topic0 = state.get('currentTopic');
  if (!_topic0 || !Array.isArray(_topic0.items) || _topic0.items.length === 0) {
    exitForEmptyQuestions();
    return false;
  }

  state.resetForGame();
  try { orderedRound?.clear?.(); } catch (_e) { /* ignore */ }
  state.set('fighterMode', false);
  try { fighter?.disable?.(); } catch (_e) { /* ignore */ }

  state.set('gameActive', true);
  state.set('paused', false);
  state.set('correctOnce', 0);
  state.set('wrongAttempts', 0);
  state.set('streak', 0);
  state.set('maxStreak', 0);
  state.set('targetPool', []);
  state.set('targetSpawnMiss', 0);
  state.set('skipCount', 0);

  const topic = state.get('currentTopic');
  const isMathTopic = !!(topic && (topic.generator === 'math' || (topic as any).type === 'math' || (topic as any).playType === 'math'));
  if (isMathTopic) {
    if (math && math.startSession) math.startSession(topic);
  } else if (math && math.teardown) {
    math.teardown();
  }

  const startPrepMod = startPrep;
  const selectedLevelId = ctx.getSelectedLevelId();
  const prep = startPrepMod && startPrepMod.prepareRoundSetup
    ? startPrepMod.prepareRoundSetup({
        config,
        topic,
        selectedLevelId,
        utilsShuffle: (arr: any[]) => utils.shuffle(arr)
      })
    : null;
  const level = prep ? prep.level : null;
  if (prep) {
    state.set('targetTotal', prep.targetTotal);
    state.set('passRate', prep.passRate);
    state.set('currentLevelId', prep.currentLevelId);
    if (prep.soundPackId) audio.setSoundPack(prep.soundPackId);
  } else {
    const targetTotal = roundConfig ? roundConfig.resolveTargetTotal(config, level) : (config.TARGET_TOTAL || 20);
    state.set('targetTotal', targetTotal);
    state.set('passRate', (level && (level as any).passRate) || config.PASS_RATE || 0.9);
    const currentLevelId = selectedLevelId || (level && (level as any).levelId) || `${(topic && (topic as any).id) || 'level'}-lv1`;
    state.set('currentLevelId', currentLevelId);
    if (level && (level as any).soundPackId) audio.setSoundPack((level as any).soundPackId);
  }

  const items = prep ? prep.itemsForPool : [...((topic && (topic as any).items) || [])];
  if (!prep && !isMathTopic) utils.shuffle(items);
  state.set('gameItems', items);
  state.set('targetPool', [...items]);

  teardown.hideOverlays();
  teardown.clearPhraseUi();
  gameFonts?.applyRandomGameFont?.();

  const skinPickerMod = skinPicker;
  const KID_UNSAFE_SKINS = new Set(['gloom-forest', 'ink']);
  let skinToApply: any = null;
  if (skinPickerMod && skinPickerMod.pickSkinForRound) {
    try {
      skinToApply = skinPickerMod.pickSkinForRound({
        skins: config.SKINS || [],
        levelSkinId: level && (level as any).skinId,
        skinChoice: state.get('skinChoice'),
        access,
        kidUnsafeIds: KID_UNSAFE_SKINS,
        randPick: (arr: any[]) => utils.randPick(arr)
      });
    } catch (_e) { /* ignore */ }
  }

  try { modes.beginVariantSession?.(); } catch (_e) { /* ignore */ }
  try { state.set('currentMode', modes.resolveModeId(topic)); } catch (_e) { /* ignore */ }
  try { if (applySkin) applySkin(skinToApply); } catch (_e) { /* ignore */ }
  try {
    const variantMeta = modes.getVariantMeta?.(modes.currentVariantId?.());
    if (variantMeta && variantMeta.id !== 'find') {
      ui.showLevelToast(`🎲 本局玩法：${variantMeta.name} · ${variantMeta.hint}`);
    }
  } catch (_e) { /* ignore */ }

  ui.updateGameDisplay();
  ui.showScreen('game-screen');
  ui.updateCoinDisplay();
  if (pickNewTarget) pickNewTarget();
  ui.syncLevelSwitch?.();
  hud?.sync?.();
  if (!isStaticRunner()) {
    try { spawn.startContinuousSpawn?.(); } catch (_e) { /* ignore */ }
    requestAnimationFrame(() => {
      if (state.get('gameActive') && !state.get('paused')) {
        try { spawn.reflowVisible?.(); } catch (_e) { /* ignore */ }
      }
    });
  }
  events.emit(events.EVENTS.GAME_START);
  return true;
}
