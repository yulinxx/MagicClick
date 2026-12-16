export type RoundEndInput = {
  done: number;
  total: number;
  wrongClicks: number;
  skipped?: number;
  passRate?: number;
  starRules?: Array<{ minPercent: number; stars: number }>;
};

export type RoundEndResult = {
  done: number;
  total: number;
  wrongClicks: number;
  skipped: number;
  attempts: number;
  accuracy: number;
  percent: number;
  pass: boolean;
  stars: number;
};

function defaultCalcStars(percent: number, starRules?: Array<{ minPercent: number; stars: number }>): number {
  const rules = starRules || [];
  for (let i = 0; i < rules.length; i++) {
    if (percent >= rules[i].minPercent) return rules[i].stars;
  }
  return 0;
}

export function computeRoundResult(input: RoundEndInput): RoundEndResult {
  const done = Number(input.done) || 0;
  const total = Math.max(1, Number(input.total) || 1);
  const wrongClicks = Math.max(0, Number(input.wrongClicks) || 0);
  const skipped = Math.max(0, Number(input.skipped) || 0);
  const passRate = typeof input.passRate === 'number' ? input.passRate : 0.9;
  const attempts = done + wrongClicks;
  const accuracy = attempts > 0 ? done / attempts : 1;
  const percent = Math.round(accuracy * 100);
  const pass = accuracy >= passRate;
  const stars = defaultCalcStars(percent, input.starRules);
  return { done, total, wrongClicks, skipped, attempts, accuracy, percent, pass, stars };
}

export type EndScreenText = { title: string; detail: string };

export function buildEndScreenText(opts: {
  stars: number;
  pass: boolean;
  wrongClicks: number;
  skipped: number;
  done: number;
  total: number;
}): EndScreenText {
  const { stars, pass, wrongClicks, skipped, done, total } = opts;
  let title: string;
  if (stars === 3) {
    title = wrongClicks === 0 ? '🎉 太棒啦！全部答对！' : '🎉 太棒啦！满分通关！';
  } else if (pass) {
    title = '✨ 闯关成功！';
  } else {
    title = '💪 再试一次吧！';
  }
  const detail = `答对 ${done} / ${total} 题`
    + (wrongClicks ? `，点错 ${wrongClicks} 次` : '')
    + (skipped ? `，跳过 ${skipped} 次` : '');
  return { title, detail };
}

export function shouldExitForEmptyNoAnswers(opts: {
  hasItems: boolean;
  correctOnce: number;
  wrongClicks: number;
}): boolean {
  const emptyPool = !opts.hasItems;
  return emptyPool && (Number(opts.correctOnce) || 0) === 0 && (Number(opts.wrongClicks) || 0) === 0;
}
