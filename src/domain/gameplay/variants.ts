import type { Topic } from '../model';

export type VariantTopicKind = 'math' | 'pair-word' | 'dialogue';

export interface PlayVariantMeta {
  id: string;
  name: string;
  hint: string;
  icon?: string;
  access: { minTier: 'free' | 'supporter' | 'premium' };
  // 仅禁止指定主题 id；未声明时使用普通认读主题名单。
  deniedTopicIds?: readonly string[];
  // 按题目语义排除专属玩法，避免变体抢占数学、拼词语和对话。
  excludedTopicKinds?: readonly VariantTopicKind[];
  // 特殊主题许可可由注册方补充；所有声明的条件按 AND 组合。
  allowTopic?: (topic: Topic | null | undefined) => boolean;
  // 静态呈现优先的变体可在静态偏好下替代普通静态点选。
  preferStatic?: boolean;
  // 显式选择时允许绕过普通认读主题黑名单，但仍遵守专属题目排除；不会抢占 build。
  allowExplicitTopicOverride?: boolean;
  // 默认随机池只收录显式允许的变体。
  randomEligible?: boolean;
}

const STANDARD_DENIED_TOPIC_IDS = [
  'en-alphabet',
  'en-words',
  'en-common',
  'zh-pinyin',
  'zh-numbers',
  'math'
] as const;

const BUILT_IN_PLAY_VARIANTS: PlayVariantMeta[] = [
  {
    id: 'find',
    name: '找一找',
    hint: '听一听，点出目标',
    access: { minTier: 'free' },
    deniedTopicIds: STANDARD_DENIED_TOPIC_IDS
  },
  {
    id: 'odd',
    name: '火眼金睛',
    hint: '找出和其他不一样的那个',
    access: { minTier: 'free' },
    deniedTopicIds: STANDARD_DENIED_TOPIC_IDS,
    randomEligible: true
  },
  {
    id: 'rush',
    name: '限时冲刺',
    hint: '每题 6 秒，快！点出目标',
    access: { minTier: 'free' },
    deniedTopicIds: STANDARD_DENIED_TOPIC_IDS,
    randomEligible: true
  },
  {
    id: 'peek',
    name: '遮遮看',
    hint: '从遮挡里认出目标字，点出来',
    access: { minTier: 'free' },
    deniedTopicIds: [],
    excludedTopicKinds: ['math', 'pair-word', 'dialogue'],
    preferStatic: true,
    allowExplicitTopicOverride: true,
    randomEligible: false
  }
];

const BUILT_IN_IDS = new Set(BUILT_IN_PLAY_VARIANTS.map(v => v.id));

function cloneVariant(variant: PlayVariantMeta): PlayVariantMeta {
  return {
    ...variant,
    access: { ...variant.access },
    deniedTopicIds: variant.deniedTopicIds ? [...variant.deniedTopicIds] : undefined,
    excludedTopicKinds: variant.excludedTopicKinds ? [...variant.excludedTopicKinds] : undefined
  };
}

export let PLAY_VARIANTS: PlayVariantMeta[] = BUILT_IN_PLAY_VARIANTS.map(cloneVariant);
export let PLAY_VARIANT_IDS: string[] = PLAY_VARIANTS.map(v => v.id);

function commit(next: PlayVariantMeta[]): void {
  PLAY_VARIANTS = next;
  PLAY_VARIANT_IDS = next.map(v => v.id);
}

export function listPlayVariants(): PlayVariantMeta[] {
  return PLAY_VARIANTS.map(cloneVariant);
}

export function getPlayVariantMeta(id: string): PlayVariantMeta | null {
  const found = PLAY_VARIANTS.find(v => v.id === id);
  return found ? cloneVariant(found) : null;
}

export function registerPlayVariant(variant: PlayVariantMeta): void {
  if (!variant || typeof variant.id !== 'string' || !variant.id.trim()) {
    throw new Error('[gameplay] variant id must be a non-empty string');
  }
  if (typeof variant.name !== 'string' || typeof variant.hint !== 'string') {
    throw new Error(`[gameplay] variant ${variant.id} requires name and hint`);
  }
  if (!variant.access || !['free', 'supporter', 'premium'].includes(variant.access.minTier)) {
    throw new Error(`[gameplay] variant ${variant.id} requires a valid access.minTier`);
  }
  if (PLAY_VARIANTS.some(v => v.id === variant.id)) {
    throw new Error(`[gameplay] duplicate play variant: ${variant.id}`);
  }
  commit([...PLAY_VARIANTS, cloneVariant(variant)]);
}

export function unregisterPlayVariant(id: string): boolean {
  if (BUILT_IN_IDS.has(id)) return false;
  const next = PLAY_VARIANTS.filter(v => v.id !== id);
  if (next.length === PLAY_VARIANTS.length) return false;
  commit(next);
  return true;
}
