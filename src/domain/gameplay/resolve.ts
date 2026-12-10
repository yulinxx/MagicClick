import type { GameplaySettings, Topic } from '../model';
import type { Gameplay, ResolutionContext } from './contract';
import type { GameplayRegistry } from './registry';

export const PLAY_VARIANT_IDS = ['find', 'odd', 'rush'] as const;
export type PlayVariantId = (typeof PLAY_VARIANT_IDS)[number];

export function isPlayVariant(id: unknown): id is PlayVariantId {
  return typeof id === 'string' && (PLAY_VARIANT_IDS as readonly string[]).includes(id);
}

export function variantAllowed(topic: Topic | null | undefined): boolean {
  const topicId = String(topic?.id || '');
  return !/^(en-alphabet|en-words|en-common|zh-pinyin|zh-numbers|math)$/.test(topicId);
}

export function isOrderedTopic(topic: Topic | null | undefined, lang?: string): boolean {
  if (!topic) return false;
  if ((topic as any).playMode === 'static-order') return true;
  if ((lang || topic.lang) === 'en') return topic.type === 'sentence';
  if (topic.type === 'phrase') return true;
  if (topic.type === 'word' && Array.isArray(topic.items)
    && topic.items.some((it: any) => String(it?.text || '').length >= 2)) return true;
  return false;
}

export function isMathTopic(topic: Topic | null | undefined): boolean {
  return !!(topic && ((topic as any).generator === 'math' || topic.type === 'math' || (topic as any).playType === 'math'));
}

export function isPairWordTopic(topic: Topic | null | undefined): boolean {
  return !!(topic && ((topic as any).playType === 'word-pair' || topic.type === 'word-pair'));
}

export function isDialogueTopic(topic: Topic | null | undefined): boolean {
  return !!(topic && ((topic as any).playType === 'dialogue' || (topic as any).playMode === 'dialogue' || topic.type === 'dialogue'));
}

export function isMatchTopic(topic: Topic | null | undefined): boolean {
  return !!(topic && topic.type === 'pair');
}

export function isBuildTopic(topic: Topic | null | undefined, lang?: string): boolean {
  if (!topic) return false;
  if ((lang || topic.lang) === 'en') return topic.type === 'sentence';
  if (topic.type === 'phrase') return true;
  if (topic.type === 'word' && Array.isArray(topic.items)
    && topic.items.some((it: any) => String(it?.text || '').length >= 2)) return true;
  return false;
}

export function normalizeVariantPref(raw: unknown): 'off' | PlayVariantId | 'random' {
  if (raw === 'off' || raw === 'random') return raw;
  if (isPlayVariant(raw)) return raw;
  return 'find';
}

export function resolveGameplayId(topic: Topic | null | undefined, ctx: ResolutionContext): string {
  const settings: GameplaySettings = ctx.settings || {};
  const lang = (topic?.lang as string) || (settings as any).language;
  const fighterMode = !!ctx.fighterMode;
  const playStyle = settings.playStyle || 'dynamic';
  const orderedStyle = settings.orderedStyle || 'tap';

  if (isPairWordTopic(topic)) return 'pair-word';
  if (isMathTopic(topic)) return 'math';
  if (isDialogueTopic(topic)) return 'dialogue';

  // static resolver (mirrors js/modes-static.js)
  if (!fighterMode && isOrderedTopic(topic, lang)) {
    if (orderedStyle === 'dynamic') {
      // fall through to build detect
    } else {
      return 'static-order';
    }
  } else if (!fighterMode && playStyle === 'static' && !isMatchTopic(topic) && !isMathTopic(topic) && !isPairWordTopic(topic)) {
    return 'static-find';
  }

  if (isMatchTopic(topic)) return 'match';
  if (isBuildTopic(topic, lang)) return 'build';

  const pref = normalizeVariantPref(settings.playVariant);
  const sessionVariant = ctx.sessionVariantId || null;
  if (variantAllowed(topic) && pref && pref !== 'off' && pref !== 'find') {
    const id = pref === 'random' ? (sessionVariant && isPlayVariant(sessionVariant) ? sessionVariant : 'find') : pref;
    if (id && id !== 'find' && isPlayVariant(id)) return id;
  }
  return 'find';
}

export function resolveGameplay(topic: Topic | null | undefined, ctx: ResolutionContext, registry: GameplayRegistry): Gameplay {
  const id = resolveGameplayId(topic, ctx);
  return registry.byId(id) || registry.byId('find') || registry.resolve((topic || { id: 'unknown' }) as Topic, ctx);
}
