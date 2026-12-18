import { resolveTargetTotal as resolveTargetTotalShared } from './round-config';

export type LevelLike = {
  levelId?: string;
  skinId?: string;
  soundPackId?: string;
  targetTotal?: number;
  passRate?: number;
  categoryId?: string;
  id?: string;
  [k: string]: unknown;
};

export function minTargetTotalFromConfig(config: { MIN_TARGET_TOTAL?: number; TARGET_TOTAL?: number }): number {
  const min = Number(config && config.MIN_TARGET_TOTAL) || Number(config && config.TARGET_TOTAL) || 20;
  return min;
}

export function resolveTargetTotalFromConfig(config: { MIN_TARGET_TOTAL?: number; TARGET_TOTAL?: number }, level: LevelLike | null | undefined): number {
  return resolveTargetTotalShared(config as any, level as any);
}

export function prepareRoundSetup(opts: {
  config: { LEVELS?: LevelLike[]; TARGET_TOTAL?: number; PASS_RATE?: number; MIN_TARGET_TOTAL?: number };
  topic: { items?: unknown[]; id?: string; levelId?: string; generator?: string; type?: string; playType?: string; [k: string]: unknown } | null | undefined;
  selectedLevelId?: string | null;
  utilsShuffle?: (arr: unknown[]) => void;
}): {
  level: LevelLike | null;
  isMathTopic: boolean;
  itemsForPool: unknown[];
  targetTotal: number;
  passRate: number;
  currentLevelId: string;
  soundPackId: string | null;
} {
  const { config, topic, selectedLevelId, utilsShuffle } = opts;
  const isMathTopic = !!(topic && (topic.generator === 'math' || (topic as any).type === 'math' || (topic as any).playType === 'math'));
  const levels = (config && config.LEVELS) || [];
  const level = (selectedLevelId && levels.find((l: any) => l.levelId === selectedLevelId))
    || levels.find((l: any) => l.levelId === (topic && (topic as any).levelId))
    || levels.find((l: any) => l.categoryId === (topic && (topic as any).id))
    || null;

  const targetTotal = resolveTargetTotalFromConfig(config as any, level);
  const passRate = (level && (level as any).passRate) || (config && (config as any).PASS_RATE) || 0.9;
  const currentLevelId = selectedLevelId || (level && level.levelId) || `${(topic && (topic as any).id) || 'level'}-lv1`;
  const soundPackId = level && (level as any).soundPackId ? String((level as any).soundPackId) : null;

  const itemsForPool = Array.isArray(topic && (topic as any).items) ? [...(topic as any).items] : [];
  if (!isMathTopic && typeof utilsShuffle === 'function') {
    utilsShuffle(itemsForPool);
  }

  return {
    level,
    isMathTopic,
    itemsForPool,
    targetTotal,
    passRate,
    currentLevelId,
    soundPackId
  };
}
