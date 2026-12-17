import {
  computeRecentWindowSize,
  selectTargetFromPool,
  updateRecentTexts
} from './target-pick';

/**
 * 换题主流程：显式接收状态与副作用回调，避免继续在 game.js 内抓取全局模块。
 * 纯选择逻辑复用 target-pick.ts；本模块只负责按顺序编排状态转换与渲染副作用。
 */
export function pickNewTargetFlow(ctx: {
  state: any;
  utils: any;
  utilsGame: any;
  math: any;
  modes: any;
  spawn: any;
  rushTimer: any;
  staticLayout: any;
  teardown: any;
  hints: any;
  ui: any;
  audio: any;
  events: any;
  currentTargetTotal: () => number;
  endGame: () => void;
  exitForEmptyQuestions: () => void;
  isStaticRunner: () => boolean;
  currentCapabilities: (namespace: string) => any;
  getRecentTexts: () => string[];
  setRecentTexts: (texts: string[]) => void;
  getCurrentTarget: () => any;
  setCurrentTarget: (target: any) => void;
  setLocked: (locked: boolean) => void;
  updateTargetDisplay: () => void;
  showSkipButton: () => void;
  replayTarget: () => void;
  runWhenActive: (fn: () => void, delay?: number) => unknown;
  currentPoemLineText: () => string | null;
}): void {
  const {
    state, utils, utilsGame, math, modes, spawn, rushTimer, staticLayout, teardown,
    hints, ui, audio, events,
    currentTargetTotal, endGame, exitForEmptyQuestions, isStaticRunner,
    currentCapabilities, getRecentTexts, setRecentTexts, getCurrentTarget,
    setCurrentTarget, setLocked, updateTargetDisplay, showSkipButton,
    replayTarget, runWhenActive, currentPoemLineText
  } = ctx;

  if (!state.get('gameActive') || state.get('paused')) return;

  // 达成目标数 → 结算（不再依赖词库是否用完）
  const total = currentTargetTotal();
  if (state.get('correctOnce') >= total) {
    endGame();
    return;
  }

  const topic = state.get('currentTopic');
  const items = (topic && topic.items) || [];
  if (items.length === 0) {
    exitForEmptyQuestions();
    return;
  }

  // 数学题换题：不清屏。上一题选项标记为「过期」后继续飞走，
  // 新题选项连续补入，画面上始终有泡泡流动（点击过期泡泡不计对错）。
  const isMathTopic = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
  if (isMathTopic) math?.expireOldChoices?.();

  // 题目级去重：最近 N 题不出现同一文本（按文本比较，避免同词重复条目对象不同而漏判）
  const uniqueTexts = new Set(items.map((item: any) => item.text)).size;
  const winSize = computeRecentWindowSize(uniqueTexts);

  let pool = state.get('targetPool') || [];
  if (pool.length === 0) {
    pool = [...items];
    utils.shuffle(pool);
  }
  const prev = getCurrentTarget();
  const selection = selectTargetFromPool({
    pool,
    recentTexts: getRecentTexts(),
    winSize,
    prevText: prev && prev.text
  });
  const recentTexts = selection.resetRecent ? [] : getRecentTexts();
  const target = pool.splice(selection.index, 1)[0];
  state.set('targetPool', pool);
  setRecentTexts(updateRecentTexts(recentTexts, target && target.text, winSize));

  setCurrentTarget(target);
  setLocked(false);
  state.set('currentTarget', target);

  // 根据 topic 自动 resolve 模式 + 初始化
  modes.initForTarget(target, topic);
  // 找一找保留旧泡泡为有效选项；其它动态玩法换题只停用旧题判定，退出/重开才彻底清场。
  if (!isStaticRunner() && !currentCapabilities('spawn').keepPreviousChoices) spawn.expireCurrentChoices?.();
  // 换题时可能沿用上一句留下的同名飞行词，同样需要当前答案的回收保护。
  spawn.promoteCurrentNeed?.();
  // 限时冲刺：为本题重启倒计时（其它玩法内部会直接跳过）
  rushTimer.start();

  updateTargetDisplay();
  utilsGame.updateBuildHints();
  // 先让「换一个」就位：静态布局要实测它的下沿来计算安全区
  showSkipButton();
  // 静态玩法：新目标 → 重建整批（点选泡泡 / 排序槽位）
  if (isStaticRunner()) {
    // 静态玩法不使用战斗机输入通道，避免两套点击/命中同时生效
    if (state.get('fighterMode')) {
      state.set('fighterMode', false);
      teardown.disableFighter();
    }
    staticLayout.renderBatch();
  } else {
    // 声明整批补题的玩法在换题后立即请求补发。
    if (currentCapabilities('spawn').requestRefill) spawn.requestRefill?.();
  }
  hints.showHint();
  ui.updateGameDisplay();

  // 声音优先：整句玩法先读当前句；其它玩法沿用延迟重听。
  if (currentCapabilities('speech').beforeNext === 'idiom') {
    // 学古诗：**只念当前一句**，不全念完；整首诗完成后再整首重读（见 static-layout.finishSequence）
    const poemLine = currentPoemLineText();
    const speakText = poemLine != null ? poemLine : modes.displayTextFor(target);
    audio.speakIdiom(speakText, state.get('language') === 'en' ? 'en-US' : 'zh-CN');
  } else {
    runWhenActive(() => replayTarget(), 250);
  }

  events.emit(events.EVENTS.TARGET_CHANGE, target);
}
