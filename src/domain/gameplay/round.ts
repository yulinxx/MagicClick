import type {
  AnswerInput,
  Effect,
  Gameplay,
  GameplayRound,
  Presentation,
  RoundInput,
  RoundShared,
  Verdict
} from './contract';

/**
 * 领域层回合编排：运行时只通过这些纯函数调用具体玩法，
 * 不再各自复制 startRound / present / accept 的调用与归一化逻辑。
 * 本文件不依赖 DOM、浏览器 API 或 App 注册中心。
 */

function requireGameplay<T extends GameplayRound>(gameplay: Gameplay<T> | null | undefined): Gameplay<T> {
  if (!gameplay || typeof gameplay.startRound !== 'function'
    || typeof gameplay.present !== 'function' || typeof gameplay.accept !== 'function') {
    throw new Error('[domain] 玩法未实现 startRound/present/accept 契约');
  }
  return gameplay;
}

/** 创建一回合的状态；输入必须带主题，避免上层把未初始化的 shared 透传进来。 */
export function startRound<T extends GameplayRound>(
  gameplay: Gameplay<T> | null | undefined,
  input: RoundInput
): T {
  const impl = requireGameplay(gameplay);
  if (!input || !input.shared || !input.shared.topic) {
    throw new Error('[domain] startRound 需要 shared.topic');
  }
  return impl.startRound(input);
}

/** 把回合状态投影成展示模型；prompt 缺失时回落到玩法自身的 prompt()。 */
export function present<T extends GameplayRound>(
  gameplay: Gameplay<T> | null | undefined,
  round: T,
  shared: RoundShared
): Presentation {
  const impl = requireGameplay(gameplay);
  const result = impl.present(round, shared) || { items: [] };
  const prompt = result.prompt ?? (typeof impl.prompt === 'function' ? impl.prompt(round) : null);
  return {
    ...result,
    items: Array.isArray(result.items) ? result.items : [],
    prompt: prompt || null
  };
}

/** 判定一次作答并附加语义特效；特效只是描述，播放由 Web 适配层决定。 */
export function accept<T extends GameplayRound>(
  gameplay: Gameplay<T> | null | undefined,
  round: T,
  input: AnswerInput
): Verdict {
  const impl = requireGameplay(gameplay);
  const base = impl.accept(round, input);
  const effects: Effect[] = typeof impl.effects === 'function' ? impl.effects(round, base) : [];
  return { ...base, effects };
}
