import type { TopicEntryPlan } from './topic-plan';

export type ResolveTopicItemsResult =
  | { ok: true; items: any[] }
  | { ok: false; reason: 'superseded-while-loading' };

/**
 * 解析进入主题时实际使用的题目列表。
 * - 数学题同步生成；不做请求取消判断（调用方在前后统一检查）。
 * - 普通题库按需加载；加载完成后若请求已过期，返回取消结果。
 * 行为与原 game.js enterTopic 保持一致。
 */
export async function resolveTopicItems(ctx: {
  topic: any;
  plan: TopicEntryPlan;
  level: any;
  repo: any;
  math: any;
  mathGen: any;
  progress: any;
  isCurrentRequest: () => boolean;
}): Promise<ResolveTopicItemsResult> {
  const { topic, plan, repo, math, mathGen, progress, isCurrentRequest } = ctx;
  let items = Array.isArray(topic.items) ? topic.items : [];

  if (plan.isMath) {
    const gen = mathGen;
    if (gen && topic.mulTableMode && typeof gen.buildMulTablePool === 'function') {
      // 九九乘法表：初/中/高按因数范围出题，随机档(levelNum=0)用全表；
      // 每局重新洗牌，多备几题作缓冲。只有初级题目会语音报答案。
      items = gen.buildMulTablePool(24, plan.random ? 0 : plan.levelNum);
    } else if (gen && topic.dailyMode && typeof gen.buildPool === 'function') {
      const date = math?.todayKey?.() || '';
      let daily = progress?.getMathDaily?.(date);
      if (!daily || !Array.isArray(daily.questions) || !daily.questions.length) {
        const qs = gen.buildPool(0, 5, 15);
        progress?.saveMathDaily?.(date, qs);
        daily = { questions: qs };
      }
      items = daily.questions.map((q: any) => Object.assign({}, q));
    } else if (gen && topic.reviewMode && typeof gen.buildReviewPool === 'function') {
      items = gen.buildReviewPool(progress?.getMathReview?.() || [], 24);
    } else if (gen && typeof gen.buildPool === 'function') {
      items = gen.buildPool(plan.random ? 0 : plan.levelNum, plan.totalLevels, 24);
    } else {
      items = [];
    }
    return { ok: true, items };
  }

  // 调用方显式传入自定义 items 且未指定级别时，尊重调用方（如测试/子集/自定义词包）
  const hasCustomItems = Array.isArray(topic.items) && topic.items.length > 0;
  const shouldLoad = !hasCustomItems || !!ctx.level || plan.random || !!topic.forceLoad;
  if (shouldLoad) {
    try {
      if (plan.random) {
        items = await repo.range(plan.lang, plan.sourceKey, 1, plan.totalLevels);
      } else {
        const loaded = await repo.level(plan.lang, plan.sourceKey, plan.levelNum || 1);
        if (loaded && Array.isArray(loaded.items) && loaded.items.length) items = loaded.items;
      }
    } catch (e) {
      console.warn('[game] 词库加载失败，回退种子', e);
    }
  }
  if (!isCurrentRequest()) {
    return { ok: false, reason: 'superseded-while-loading' };
  }
  if (!items || !items.length) items = Array.isArray(topic.items) ? topic.items : [];
  return { ok: true, items };
}
