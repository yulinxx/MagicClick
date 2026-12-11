import type { Item, Topic } from '../model';

export interface OddPickInput {
  target: Item | null;
  decoy: Item | null;
  screenTexts: readonly string[];
  missCount: number;
  displayText: (item: Item) => string;
  normalize: (text: string, item?: Item | null) => string;
}

export interface OddPickResult {
  item: Item | null;
  missCount: number;
}

export function pickOddSpawn(input: OddPickInput): OddPickResult {
  const { target, decoy, screenTexts, displayText, normalize } = input;
  if (!target) return { item: null, missCount: input.missCount || 0 };
  const list = Array.isArray(screenTexts) ? screenTexts : Array.from(screenTexts || []);
  const screen = new Set(list.map(t => normalize(t)));
  const targetShown = screen.has(normalize(displayText(target), target));
  if (!targetShown) return { item: target, missCount: 0 };
  if (decoy && !screen.has(normalize(displayText(decoy), decoy))) {
    return { item: decoy, missCount: (input.missCount || 0) + 1 };
  }
  return { item: null, missCount: input.missCount || 0 };
}

export function chooseOddDecoy(target: Item | null, topic: Topic | null, pick: <T>(items: readonly T[]) => T | undefined, displayText: (item: Item) => string, normalize: (text: string, item?: Item | null) => string, screenTexts: readonly string[] = []): Item | null {
  if (!target || !topic) return null;
  const list = Array.isArray(screenTexts) ? screenTexts : Array.from(screenTexts || []);
  const screen = new Set(list.map(t => normalize(t)));
  const pool = (topic.items || []).filter(i => i && i.text !== target.text && !screen.has(normalize(displayText(i), i)));
  return pick(pool) || null;
}
