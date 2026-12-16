import { createDefaultRandom } from '../../ports/random';
import {
  defaultRegistry,
  startRound,
  present,
  accept,
  pickFindSpawn,
  judgeFindAnswer,
  toTraditional,
  normalizeFindKey
} from '../../domain/gameplay';
import { pickOddSpawn, chooseOddDecoy } from '../../domain/gameplay/odd';
import {
  isPlayVariant,
  variantAllowed,
  normalizeVariantPref,
  resolveGameplayId,
  isOrderedTopic,
  classifyTopic
} from '../../domain/gameplay/resolve';
import {
  listPlayVariants,
  getPlayVariantMeta,
  registerPlayVariant,
  unregisterPlayVariant
} from '../../domain/gameplay/variants';

type AnyItem = { text?: string; [k: string]: unknown };
type AnyTopic = { id?: string; items?: AnyItem[]; [k: string]: unknown };

type RandomPort = ReturnType<typeof createDefaultRandom>;

export interface GameplayFacadeOptions {
  /** 由组合根注入的 state 读取口；不传则退回 legacy 全局 App（仅兼容期使用）。 */
  getState?: (key: string) => unknown;
  /** 简繁映射表；领域层保持平台无关，由平台侧提供。 */
  getTradMap?: () => Record<string, string> | undefined;
  random?: RandomPort;
}

function legacyReadState(key: string): unknown {
  const g = globalThis as any;
  const st = g.App && typeof g.App.get === 'function' ? g.App.get('state') : null;
  if (st && typeof st.get === 'function') return st.get(key);
  return undefined;
}

/**
 * 创建领域核心门面。新增代码必须显式注入依赖；不再从模块内部抓取 window.App。
 */
export function createGameplayFacade(options: GameplayFacadeOptions = {}) {
  const random = options.random || createDefaultRandom();
  const readState = options.getState || legacyReadState;
  const getTradMap = options.getTradMap || (() => (globalThis as unknown as { TRAD_FULL?: Record<string, string> }).TRAD_FULL);

  const normalize = (text: unknown, item?: AnyItem | null, topicId?: string): string =>
    normalizeFindKey(text, item as never, { topicId, tradMap: getTradMap() });

  return {
  registry: defaultRegistry,
  random,

  /** 领域回合三件套：运行时不再各自实现 startRound/present/accept。 */
  startRound(id: string, input: any) {
    const gameplay = defaultRegistry.byId(id);
    if (!gameplay) throw new Error(`[domain] 未注册的玩法：${id}`);
    return startRound(gameplay, input);
  },

  present(id: string, round: any, shared: any) {
    const gameplay = defaultRegistry.byId(id);
    if (!gameplay) throw new Error(`[domain] 未注册的玩法：${id}`);
    return present(gameplay, round, shared);
  },

  accept(id: string, round: any, input: any) {
    const gameplay = defaultRegistry.byId(id);
    if (!gameplay) throw new Error(`[domain] 未注册的玩法：${id}`);
    return accept(gameplay, round, input);
  },

  buildResolutionContext() {
    return {
      settings: {
        playVariant: readState('playVariant') as string,
        playStyle: readState('playStyle') as string,
        orderedStyle: readState('orderedStyle') as string,
        tradMode: !!readState('tradMode'),
        language: readState('language') as string
      },
      sessionVariantId: (readState('sessionVariantId') as string) || null,
      fighterMode: !!readState('fighterMode'),
      levelId: (readState('currentLevelId') as string) || null
    };
  },

  resolveModeId(topic: AnyTopic | null | undefined, ctx?: any) {
    return resolveGameplayId(topic as any, ctx || this.buildResolutionContext());
  },

  isPlayVariant(id: unknown) {
    return isPlayVariant(id);
  },

  isOrderedTopic(topic: AnyTopic | null | undefined, lang?: string) {
    return isOrderedTopic(topic as any, lang);
  },

  /** 主题语义分类唯一入口（math / pair-word / dialogue / match / ordered / find）。 */
  classifyTopic(topic: AnyTopic | null | undefined, lang?: string) {
    return classifyTopic(topic as any, lang || (this.buildResolutionContext().settings as any).language);
  },

  variantAllowed(topic: AnyTopic | null | undefined, id?: string) {
    return variantAllowed(topic as any, id);
  },

  normalizeVariantPref(raw: unknown) {
    return normalizeVariantPref(raw);
  },

  listPlayVariants() {
    // Keep legacy shape consumed by settings/UI.
    return listPlayVariants();
  },

  getPlayVariantMeta(id: string) {
    return getPlayVariantMeta(id);
  },

  registerPlayVariant(meta: Parameters<typeof registerPlayVariant>[0]) {
    registerPlayVariant(meta);
  },

  unregisterPlayVariant(id: string) {
    return unregisterPlayVariant(id);
  },

  pickFindSpawn(input: {
    target: AnyItem | null;
    topic: AnyTopic | null;
    screenTexts: string[];
    missCount: number;
    displayText: (item: AnyItem) => string;
  }) {
    const topicId = String(input.topic?.id || '');
    return pickFindSpawn({
      target: input.target as never,
      topic: input.topic as never,
      screenTexts: input.screenTexts,
      missCount: input.missCount || 0,
      pick: <T>(items: readonly T[]) => random.pick(items),
      displayText: input.displayText as never,
      normalize: (text: string, item?: AnyItem | null) => normalize(text, item, topicId)
    });
  },

  judgeFindAnswer(input: {
    target: AnyItem | null;
    targetDisplayText: string;
    clickedDisplayText: string;
  }) {
    return judgeFindAnswer({
      target: input.target as never,
      targetDisplayText: input.targetDisplayText,
      clickedDisplayText: input.clickedDisplayText,
      normalize: (text: string, item?: AnyItem | null) => normalize(text, item)
    });
  },

  chooseOddDecoy(input: { target: AnyItem | null; topic: AnyTopic | null; screenTexts: string[]; displayText: (item: AnyItem) => string; }) {
    return chooseOddDecoy(input.target as never, input.topic as never, (items) => random.pick(items) as any, input.displayText as never, (text, item) => normalize(text, item, String(input.topic?.id || '')), input.screenTexts);
  },

  pickOddSpawn(input: { target: AnyItem | null; decoy: AnyItem | null; screenTexts: string[]; missCount: number; displayText: (item: AnyItem) => string; }) {
    return pickOddSpawn({
      target: input.target as never,
      decoy: input.decoy as never,
      screenTexts: input.screenTexts,
      missCount: input.missCount || 0,
      displayText: input.displayText as never,
      normalize: (text, item) => normalize(text, item)
    });
  },

  // Exposed for incremental migration/tests.
  toTraditional(text: unknown, item?: AnyItem | null, topicId?: string) {
    return toTraditional(text, item as never, { topicId, tradMap: getTradMap() });
  }
  };
}

/** @deprecated 仅供尚未改造的 VM 测试/旧入口使用；生产装配请用 createGameplayFacade。 */
export const gameplayFacade = createGameplayFacade();

declare global {
  interface Window {
    __gameplayCore?: ReturnType<typeof createGameplayFacade>;
  }
}

