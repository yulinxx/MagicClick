// Domain public entry: platform-independent contracts and gameplay rules.
export * from './model';
export * from './gameplay/contract';
export { startRound, present, accept } from './gameplay/round';
export { createRegistry, defaultRegistry } from './gameplay';
export { resolveGameplayId, classifyTopic, isPlayVariant } from './gameplay/resolve';
