import { verdict, type Gameplay, type RoundInput, type RoundShared, type AnswerInput, type Verdict } from './contract';
import type { Item, Topic } from '../model';
import { normalizeFindKey } from './text-policy';

export interface FindRound {
  prompt: null;
  [key: string]: unknown;
}

export interface FindPickInput {
  target: Item | null;
  topic: Topic | null;
  screenTexts: readonly string[];
  missCount: number;
  pick: <T>(items: readonly T[]) => T | undefined;
  displayText: (item: Item) => string;
  normalize: (text: string, item?: Item | null) => string;
}

export interface FindPickResult {
  item: Item | null;
  missCount: number;
}

export function pickFindSpawn(input: FindPickInput): FindPickResult {
  const { target, topic, screenTexts, pick, displayText, normalize } = input;
  if (!target || !topic) return { item: null, missCount: input.missCount || 0 };
  const list = Array.isArray(screenTexts) ? screenTexts : Array.from(screenTexts || []);
  const screen = new Set(list.map(t => normalize(t)));
  const targetShown = screen.has(normalize(displayText(target), target));
  if (!targetShown) {
    return { item: target, missCount: 0 };
  }
  const pool = (topic.items || []).filter(i =>
    i.text !== target.text && !screen.has(normalize(displayText(i), i))
  );
  if (pool.length > 0) {
    return { item: pick(pool) || null, missCount: (input.missCount || 0) + 1 };
  }
  return { item: null, missCount: input.missCount || 0 };
}

export function judgeFindAnswer(input: {
  target: Item | null;
  targetDisplayText: string;
  clickedDisplayText: string;
  normalize: (text: string, item?: Item | null) => string;
}): Verdict {
  const { target } = input;
  if (!target) return verdict('ignore');
  const hit = input.normalize(input.clickedDisplayText).toLowerCase() === input.normalize(input.targetDisplayText, target).toLowerCase();
  return verdict(hit ? 'correct' : 'wrong');
}

export const findGameplay: Gameplay<FindRound> = {
  id: 'find',
  family: 'find',
  label: '找一找',
  priority: 0,
  interaction: 'tap',

  supports() {
    return true;
  },

  startRound(_input: RoundInput): FindRound {
    return { prompt: null };
  },

  present(round: FindRound) {
    return { items: [], prompt: round.prompt };
  },

  prompt() {
    return null;
  },

  pickSpawn(_round: FindRound, shared: RoundShared): Item | null {
    const res = pickFindSpawn({
      target: shared.target,
      topic: shared.topic,
      screenTexts: shared.screenTexts || [],
      missCount: shared.missCount || 0,
      pick: <T>(items: readonly T[]) => (items.length ? items[Math.floor(Math.random() * items.length)] : undefined),
      displayText: (item) => String(item.text || ''),
      normalize: (text) => normalizeFindKey(text)
    });
    return res.item;
  },

  accept(_round: FindRound, input: AnswerInput): Verdict {
    return judgeFindAnswer({
      target: input.target,
      targetDisplayText: String(input.target ? input.target.text : ''),
      clickedDisplayText: input.displayText,
      normalize: (text, item) => normalizeFindKey(text, item)
    });
  }
};
