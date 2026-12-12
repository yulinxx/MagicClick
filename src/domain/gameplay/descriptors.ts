import { verdict, type Gameplay } from './contract';
import {
  isBuildTopic, isMatchTopic, isMathTopic, isPairWordTopic, isDialogueTopic, isOrderedTopic,
  variantAllowed, normalizeVariantPref
} from './resolve';

function base(id: string, family: string, label: string, priority: number, supports: Gameplay['supports'], variant?: Gameplay['variant']): Gameplay {
  return {
    id, family, label, priority, interaction: 'tap', variant,
    supports,
    startRound: () => ({ prompt: null }),
    present: (round) => ({ items: [], prompt: (round as any).prompt ?? null }),
    prompt: () => null,
    pickSpawn: () => null,
    accept: () => verdict('ignore')
  };
}

export const pairWordGameplay = base('pair-word', 'pair-word', '拼词语', 100, (topic) => isPairWordTopic(topic));
export const mathGameplay: Gameplay = {
  ...base('math', 'math', '数学闯关', 100, (topic) => isMathTopic(topic)),
  interaction: 'panel',
  panelView: () => ({ type: 'math', question: '' }),
  panelAction: () => ({ ok: false })
} as Gameplay;
export const dialogueGameplay = base('dialogue', 'dialogue', '英语对话', 90, (topic) => isDialogueTopic(topic));
export const staticOrderGameplay = base('static-order', 'static-order', '静态拼句', 80, (topic, ctx) => {
  const lang = (topic?.lang as string) || ((ctx.settings as any).language as string);
  return !!(!ctx.fighterMode && isOrderedTopic(topic, lang) && (ctx.settings.orderedStyle || 'tap') !== 'dynamic');
});
export const staticFindGameplay = base('static-find', 'static-find', '静态找一找', 70, (topic, ctx) => {
  const lang = (topic?.lang as string) || ((ctx.settings as any).language as string);
  return !!(!ctx.fighterMode && !isOrderedTopic(topic, lang) && !isMatchTopic(topic) && ctx.settings.playStyle === 'static');
});
export const matchGameplay = base('match', 'match', '找出配对的字', 60, (topic) => isMatchTopic(topic));
export const buildGameplay = base('build', 'build', '听一听，拼一拼', 50, (topic, ctx) => isBuildTopic(topic, (topic?.lang as string) || ((ctx.settings as any).language as string)));
function variantSelected(ctx: { settings: any; sessionVariantId?: string | null }, id: string): boolean {
  const pref = normalizeVariantPref(ctx.settings?.playVariant);
  if (pref === id) return true;
  if (pref === 'random') return ctx.sessionVariantId === id;
  return false;
}

export const oddGameplay = base('odd', 'odd', '火眼金睛', 20, (topic, ctx) => variantAllowed(topic) && variantSelected(ctx as any, 'odd'), { id: 'odd', label: '火眼金睛', icon: '👀', enabledByDefault: true });
export const rushGameplay = base('rush', 'rush', '限时冲刺', 20, (topic, ctx) => variantAllowed(topic) && variantSelected(ctx as any, 'rush'), { id: 'rush', label: '限时冲刺', icon: '⚡', enabledByDefault: true });
