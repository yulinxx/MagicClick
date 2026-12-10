import { createRegistry } from './registry';
import { findGameplay } from './find';

export const defaultRegistry = createRegistry();
defaultRegistry.register(findGameplay);

export { createRegistry } from './registry';
export { findGameplay } from './find';
export { pickFindSpawn, judgeFindAnswer } from './find';
export type { Gameplay, ResolutionContext, Verdict, GameplayRound } from './contract';
export { verdict } from './contract';
export { toTraditional, judgeText, normalizeFindKey, displayTextForFind } from './text-policy';
export type { TradOptions } from './text-policy';
