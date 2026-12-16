import { createRegistry } from './registry';
import { findGameplay } from './find';
import {
  pairWordGameplay, mathGameplay, dialogueGameplay,
  staticOrderGameplay, staticFindGameplay,
  matchGameplay, buildGameplay, oddGameplay, rushGameplay
} from './descriptors';

export const defaultRegistry = createRegistry();
defaultRegistry.register(pairWordGameplay);
defaultRegistry.register(mathGameplay);
defaultRegistry.register(dialogueGameplay);
defaultRegistry.register(staticOrderGameplay);
defaultRegistry.register(staticFindGameplay);
defaultRegistry.register(matchGameplay);
defaultRegistry.register(buildGameplay);
defaultRegistry.register(oddGameplay);
defaultRegistry.register(rushGameplay);
defaultRegistry.register(findGameplay);

export { createRegistry } from './registry';
export { findGameplay } from './find';
export { pickFindSpawn, judgeFindAnswer } from './find';
export type { Gameplay, ResolutionContext, Verdict, GameplayRound } from './contract';
export { verdict } from './contract';
export { startRound, present, accept } from './round';
export { toTraditional, judgeText, normalizeFindKey, displayTextForFind } from './text-policy';
export type { TradOptions } from './text-policy';
export { resolveGameplayId, isPlayVariant, variantAllowed, normalizeVariantPref, isOrderedTopic } from './resolve';
