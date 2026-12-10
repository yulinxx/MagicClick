import { createDefaultRandom } from '../../ports/random';
import {
  defaultRegistry,
  pickFindSpawn,
  judgeFindAnswer,
  toTraditional,
  normalizeFindKey
} from '../../domain/gameplay';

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

export const gameplayFacade = {
  registry: defaultRegistry,
  random,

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
