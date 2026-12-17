# Topic Entry Finalize Design

**Date:** 2026-12-17
**Status:** Approved in chat (small refactor)

## Goal

Extract the remaining synchronous tail of `game.enterTopic()` into a small pure orchestration function so `js/game.js` keeps only lazy-loading and request assembly.

## Scope

- In scope: move stale-request check, next-topic assembly, state/level-selection writes, start-phase marking, and startGame result marking out of `js/game.js`.
- Out of scope: changing topic loading, request invalidation semantics, startGame behavior, UI, or storage.

## Approaches

1. **Selected:** Add `src/app/game/topic-entry.ts` exporting `finalizeTopicEntry(ctx): boolean` with explicit dependencies. `game.js` passes `topicSession`, request ids/trace, topic/level/plan/items, `state`, `levelSelection`, and `startGame`.
2. Keep logic in `game.js`: no new module, but `enterTopic` remains the mixed-responsibility hotspot.
3. Extract the whole async `enterTopic` including dialogue lazy loading: larger surface and unnecessary App/lazy-module coupling.

Selected approach keeps the timing-sensitive tail testable with explicit inputs while preserving existing behavior locks.

## Design

`finalizeTopicEntry` behavior (same order as today):
1. If `topicSession.isCurrentRequest(requestId)` is false, mark trace `cancelled` with reason `superseded-before-start` and return `false`.
2. Build `nextTopic` via `buildNextTopic(topic, plan, items)`.
3. Set `state.currentTopic` and `state.language`; compute selection id via `computeSelectionId(plan, level)` and call `levelSelection.set` when present; call `state.applyScales()`.
4. Mark trace `starting`.
5. Call `startGame()`; treat `!== false` as started.
6. Mark trace `started` or `start-exited` (`start-rejected` when not started). Return started.

`js/game.js` keeps: dialogue lazy-load, `beginTopicRequest`, `planTopicEntry`, `resolveTopicItems` cancellation handling, then delegates to `finalizeTopicEntry`.

## Tests

- Existing lock: `tests/topic-loading.test.mjs` unchanged (8 cases).
- New unit tests: `tests/unit/topic-entry.test.ts` for stale-before-start cancellation, successful start, and start rejected.
- Full gate: `npm run verify`.
