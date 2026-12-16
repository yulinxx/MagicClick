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
