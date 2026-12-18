import { buildEndScreenText, computeRoundResult, shouldExitForEmptyNoAnswers } from './round-end';

function ensureEndStars(utils: any): HTMLElement {
  let el = utils.$('end-stars');
  if (!el) {
    el = document.createElement('div');
    el.id = 'end-stars';
    el.className = 'end-stars';
    const title = utils.$('end-title');
    if (title && title.parentNode) title.parentNode.insertBefore(el, title.nextSibling);
    else utils.$('end-screen')?.appendChild(el);
  }
  return el;
}

/**
 * 结算主流程：显式接收依赖，避免在 game.js 内临时抓取全局模块。
 * 调用方负责在进入本流程前完成「空题池且未作答」的退出判断。
 */
export function runEndGame(ctx: {
  state: any;
  config: any;
  utils: any;
  audio: any;
  progress: any;
  math: any;
  events: any;
  teardown: any;
  rushTimer: any;
  roundEndCalc?: {
    computeRoundResult?: typeof computeRoundResult;
    buildEndScreenText?: typeof buildEndScreenText;
  } | null;
  exitForEmptyQuestions: () => void;
  newSession: () => void;
  currentTargetTotal: () => number;
  getWrongClicks: () => number;
  clearCurrentTarget: () => void;
  lock: () => void;
}): void {
  const {
    state, config, utils, audio, progress, math, events,
    teardown, rushTimer, roundEndCalc,
    exitForEmptyQuestions, newSession, currentTargetTotal,
    getWrongClicks, clearCurrentTarget, lock
  } = ctx;

  const topic = state.get('currentTopic');
  const emptyQuestionPool = !topic || !Array.isArray(topic.items) || topic.items.length === 0;
  if (shouldExitForEmptyNoAnswers({
    hasItems: !emptyQuestionPool,
    correctOnce: state.get('correctOnce'),
    wrongClicks: getWrongClicks()
  })) {
    exitForEmptyQuestions();
    return;
  }

  state.set('gameActive', false);
  state.set('fighterMode', false);
  rushTimer.clear();
  newSession();
  teardown.stopGameSurface();
  clearCurrentTarget();
  lock();

  const done = state.get('correctOnce');
  const total = currentTargetTotal();
  const wrongClicks = getWrongClicks();
  const skipped = state.get('skipCount') || 0;
  const calc = roundEndCalc?.computeRoundResult || computeRoundResult;
  const r = calc({
    done,
    total,
    wrongClicks,
    skipped,
    passRate: state.get('passRate') || config.PASS_RATE,
    starRules: config.STAR_RULES || []
  });
  const { accuracy, percent, pass, stars } = r;
  teardown.hideSkipButton();
  state.set('paused', false);
  teardown.hideOverlays(['pause-screen', 'settings-panel']);

  // v2.6：过关/结算音效（levelUp）
  if (pass) audio.playSound('classic', 'levelUp');

  // v2.0/P1：记录关卡进度
  try {
    const currentTopic = state.get('currentTopic') || {};
    const levelId = state.get('currentLevelId') || currentTopic.levelId || `${currentTopic.id || 'level'}-lv1`;
    progress?.recordResult?.(levelId, { percent, pass, correctOnce: done, total, bestScore: percent });
  } catch (_e) { /* ignore */ }

  const buildText = roundEndCalc?.buildEndScreenText || buildEndScreenText;
  const txt = buildText({ stars, pass, wrongClicks, skipped, done, total });
  const title = txt.title;
  const detail = txt.detail;

  utils.$('end-title').textContent = title;
  const detailEl = utils.$('end-detail');
  if (detailEl) detailEl.textContent = detail;
  const starEl = ensureEndStars(utils);
  starEl.textContent = stars > 0
    ? '★'.repeat(stars) + '☆'.repeat(3 - stars)
    : '☆☆☆';
  utils.$('end-score').textContent = percent + ' / 100';
  utils.$('end-coins').textContent = state.get('coins');
  utils.$('end-streak').textContent = state.get('maxStreak');
  utils.$('end-screen').classList.remove('hidden');

  math?.endSession?.({ percent, pass, done, total, stars, accuracy, wrongClicks });
  events.emit(events.EVENTS.GAME_END, { percent, pass, done, total, stars, accuracy, wrongClicks });
}
