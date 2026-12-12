import type { GameplaySettings, Item, Topic } from '../model';

export type GameplayId = string;
export type GameplayFamily = string;
export type InteractionKind = 'tap' | 'slot' | 'panel';

export interface ResolutionContext {
  settings: GameplaySettings;
  sessionVariantId?: string | null;
  tier?: number | null;
  fighterMode?: boolean;
  levelId?: string | null;
}

export interface RoundShared {
  topic: Topic;
  target: Item | null;
  items: Item[];
  screenTexts: string[];
  missCount: number;
  [key: string]: unknown;
}

export interface RoundInput {
  shared: RoundShared;
  randomPick: <T>(items: readonly T[]) => T | undefined;
}

export interface PromptView {
  text: string;
  speakText?: string;
  plainText?: string;
  [key: string]: unknown;
}

export interface PresentedItem {
  item: Item;
  displayText: string;
  [key: string]: unknown;
}

export interface Presentation {
  items: PresentedItem[];
  prompt?: PromptView | null;
  [key: string]: unknown;
}

export interface GameplayRound {
  prompt: PromptView | null;
  [key: string]: unknown;
}

export type VerdictOutcome = 'correct' | 'wrong' | 'partial' | 'ignore';

export interface Verdict {
  outcome: VerdictOutcome;
  countWrong: boolean;
  reason?: string;
  [key: string]: unknown;
}

export interface AnswerInput {
  item: Item;
  displayText: string;
  target: Item | null;
  [key: string]: unknown;
}

export interface Effect {
  type: string;
  [key: string]: unknown;
}

export interface Gameplay<TRound extends GameplayRound = GameplayRound> {
  id: GameplayId;
  family: GameplayFamily;
  label: string;
  priority: number;
  interaction: InteractionKind;
  variant?: {
    id: string;
    label: string;
    icon?: string;
    enabledByDefault?: boolean;
  };

  supports(topic: Topic, ctx: ResolutionContext): boolean;
  startRound(input: RoundInput): TRound;
  present(round: TRound, shared: RoundShared): Presentation;
  prompt(round: TRound): PromptView | null;
  pickSpawn(round: TRound, shared: RoundShared): Item | null;
  accept(round: TRound, input: AnswerInput): Verdict;
  miss?(round: TRound, shared: RoundShared, missed: Item): void;
  isComplete?(round: TRound, shared: RoundShared): boolean;
  effects?(round: TRound, verdict: Verdict): Effect[];
}

export function verdict(outcome: VerdictOutcome, patch: Partial<Verdict> = {}): Verdict {
  return {
    outcome,
    countWrong: outcome === 'wrong',
    ...patch
  };
}
