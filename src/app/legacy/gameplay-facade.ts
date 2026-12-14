import { createDefaultRandom } from '../../ports/random';
import {
  defaultRegistry,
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
  isOrderedTopic
} from '../../domain/gameplay/resolve';
import {
  listPlayVariants,
  getPlayVariantMeta,
  registerPlayVariant,
  unregisterPlayVariant
} from '../../domain/gameplay/variants';

type AnyItem = { text?: string; [k: string]: unknown };
type AnyTopic = { id?: string; items?: AnyItem[]; [k: string]: unknown };

const random = createDefaultRandom();

function tradMap(): Record<string, string> | undefined {
  const g = globalThis as unknown as { TRAD_FULL?: Record<string, string> };
  return g.TRAD_FULL;
}

function normalize(text: unknown, item?: AnyItem | null, topicId?: string): string {
  return normalizeFindKey(text, item as never, { topicId, tradMap: tradMap() });
}

function displayTextFor(item: AnyItem | null | undefined, fallback: (item: AnyItem) => string): string {
  if (!item) return '';
  return fallback(item);
}

function readState(key: string): unknown {
  const g = globalThis as any;
  const st = g.App && typeof g.App.get === 'function' ? g.App.get('state') : null;
  if (st && typeof st.get === 'function') return st.get(key);
  return undefined;
}

export const gameplayFacade = {
  registry: defaultRegistry,
  random,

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
    return toTraditional(text, item as never, { topicId, tradMap: tradMap() });
  }
};

declare global {
  interface Window {
    __gameplayCore?: typeof gameplayFacade;
  }
}

if (typeof window !== 'undefined') {
  window.__gameplayCore = gameplayFacade;
}
