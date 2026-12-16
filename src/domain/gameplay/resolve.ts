import type { GameplaySettings, Topic } from '../model';
import type { Gameplay, ResolutionContext } from './contract';
import type { GameplayRegistry } from './registry';
import {
  getPlayVariantMeta,
  PLAY_VARIANT_IDS,
  type PlayVariantMeta
} from './variants';

export { PLAY_VARIANT_IDS };
export type PlayVariantId = string;

export function isPlayVariant(id: unknown): id is PlayVariantId {
  return typeof id === 'string' && PLAY_VARIANT_IDS.includes(id);
}

function blockedByTopicKind(topic: Topic | null | undefined, meta: PlayVariantMeta): boolean {
  const excluded = meta.excludedTopicKinds || [];
  if (excluded.includes('math') && isMathTopic(topic)) return true;
  if (excluded.includes('pair-word') && isPairWordTopic(topic)) return true;
  if (excluded.includes('dialogue') && isDialogueTopic(topic)) return true;
  return false;
}

function variantMetaAllowed(topic: Topic | null | undefined, meta: PlayVariantMeta): boolean {
  const topicId = String(topic?.id || '');
  if ((meta.deniedTopicIds || []).includes(topicId)) return false;
  if (blockedByTopicKind(topic, meta)) return false;
  return !meta.allowTopic || meta.allowTopic(topic);
}

export function variantAllowed(topic: Topic | null | undefined, id?: string): boolean {
  if (id) {
    const meta = getPlayVariantMeta(id);
    return !!meta && variantMetaAllowed(topic, meta);
  }
  const fallback = getPlayVariantMeta('find');
  return !!fallback && variantMetaAllowed(topic, fallback);
}

function staticPreferenceAllowed(topic: Topic | null | undefined, meta: PlayVariantMeta): boolean {
  // 静态优先变体沿用 peek 的显式许可：不套用普通动态认读主题黑名单。
  return !blockedByTopicKind(topic, meta)
    && (!meta.allowTopic || meta.allowTopic(topic));
}

function explicitOverrideAllowed(topic: Topic | null | undefined, meta: PlayVariantMeta): boolean {
  if (!meta.allowExplicitTopicOverride) return variantMetaAllowed(topic, meta);
  return !blockedByTopicKind(topic, meta)
    && (!meta.allowTopic || meta.allowTopic(topic));
}

function selectedVariantId(settings: GameplaySettings, sessionVariantId?: string | null): string | null {
  const pref = normalizeVariantPref(settings.playVariant);
  if (pref === 'off') return null;
  if (pref === 'random') {
    return sessionVariantId && isPlayVariant(sessionVariantId) ? sessionVariantId : 'find';
  }
  return pref;
}

function usesOrderedTokens(topic: Topic | null | undefined, lang?: string): boolean {
  if (!topic) return false;
  if ((lang || topic.lang) === 'en') return topic.type === 'sentence';
  if (topic.type === 'phrase') return true;
  if (topic.type === 'word' && Array.isArray(topic.items)
    && topic.items.some((it: any) => String(it?.text || '').length >= 2)) return true;
  return false;
}

export function isOrderedTopic(topic: Topic | null | undefined, lang?: string): boolean {
  if (topic && (topic as any).playMode === 'static-order') return true;
  return usesOrderedTokens(topic, lang);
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

/** 主题语义分类的唯一入口：运行时模块不再各自拼 `type==='math' || ...` 判断。 */
export type TopicKind = 'math' | 'pair-word' | 'dialogue' | 'match' | 'ordered' | 'find';

export function classifyTopic(topic: Topic | null | undefined, lang?: string): TopicKind {
  if (isMathTopic(topic)) return 'math';
  if (isPairWordTopic(topic)) return 'pair-word';
  if (isDialogueTopic(topic)) return 'dialogue';
  if (isMatchTopic(topic)) return 'match';
  if (isOrderedTopic(topic, lang)) return 'ordered';
  return 'find';
}

export function isBuildTopic(topic: Topic | null | undefined, lang?: string): boolean {
  return usesOrderedTokens(topic, lang);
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
  const selectedId = selectedVariantId(settings, ctx.sessionVariantId);
  const selectedMeta = selectedId ? getPlayVariantMeta(selectedId) : null;

  if (!fighterMode && isOrderedTopic(topic, lang)) {
    if (orderedStyle === 'dynamic') {
      // fall through to build detect
    } else {
      return 'static-order';
    }
  } else if (!fighterMode && playStyle === 'static' && !isMatchTopic(topic) && !isMathTopic(topic) && !isPairWordTopic(topic)) {
    // 静态优先变体会替代普通静态点选，并使用自己的整屏挂载实现。
    if (selectedId && selectedId !== 'find' && selectedMeta?.preferStatic
      && staticPreferenceAllowed(topic, selectedMeta)) return selectedId;
    return 'static-find';
  }

  if (isMatchTopic(topic)) return 'match';
  if (isBuildTopic(topic, lang)) return 'build';

  if (selectedId && selectedId !== 'find' && selectedMeta && selectedId !== 'off'
    && variantMetaAllowed(topic, selectedMeta)) return selectedId;
  // 普通主题许可未通过时，显式覆盖可处理旧版 peek 的黑名单例外；build 已在上方优先返回。
  if (!fighterMode && selectedId && selectedId !== 'find' && selectedMeta
    && selectedMeta.allowExplicitTopicOverride && explicitOverrideAllowed(topic, selectedMeta)) return selectedId;
  return 'find';
}

export function resolveGameplay(topic: Topic | null | undefined, ctx: ResolutionContext, registry: GameplayRegistry): Gameplay {
  const id = resolveGameplayId(topic, ctx);
  return registry.byId(id) || registry.byId('find') || registry.resolve((topic || { id: 'unknown' }) as Topic, ctx);
}
