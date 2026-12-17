# Topic Entry Finalize Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract the remaining synchronous tail of `enterTopic` into a testable TypeScript function without changing topic-loading behavior.

**Architecture:** Add `src/app/game/topic-entry.ts` with a pure orchestration function that takes explicit dependencies (`topicSession`, request trace/id, topic/level/plan/items, state, levelSelection, startGame). `js/game.js` keeps dialogue lazy-loading and request/item resolution, then delegates the final state/write/start sequence.

**Tech Stack:** TypeScript (strict project), Vitest unit tests, existing Node test harness (`tests/topic-loading.test.mjs`), Node/Vite build.

**Spec:** `docs/superpowers/specs/2026-12-17-topic-entry-finalize-design.md`

## Global Constraints

- Preserve existing behavior; `tests/topic-loading.test.mjs` must remain green unchanged.
- Do not add `App.get` dynamic usage or new architecture-boundary violations.
- Keep `npm run lint` at `--max-warnings 403` (0 errors, no new warnings).
- Do not add files to the `@ts-check` legacy unchecked allowlist; only reduce it.
- Run `npm run verify` before finishing.

## Review Focus

- Stale request arrives before start: function must mark `cancelled/superseded-before-start` and must not mutate topic state or call `startGame`.
- `startGame()` returns `false`: topic/language/selection/scales are applied and phase becomes `start-exited` with reason `start-rejected` (not `started`).
- Successful start: `starting` is marked before `startGame()` and `started` after it returns `!== false`.

---

### Task 1: Extract and wire topic-entry finalization

**Files:**
- Create: `src/app/game/topic-entry.ts`
- Create: `tests/unit/topic-entry.test.ts`
- Modify: `js/game.js` (enterTopic tail)
- Modify: `src/main.ts` (register `topicEntry` export)
- Test: `tests/topic-loading.test.mjs` (existing lock, unchanged)

**Interfaces:**
- Consumes: `buildNextTopic`, `computeSelectionId`, `TopicEntryPlan` from `src/app/game/topic-plan.ts`; `TopicSession` shape from `src/app/game/topic-session.ts`.
- Produces: `finalizeTopicEntry(ctx): boolean` from `src/app/game/topic-entry.ts`, registered as `App.get('topicEntry').finalizeTopicEntry` by `src/main.ts`.

- [ ] **Step 1: Write the failing unit test**

Create `tests/unit/topic-entry.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { finalizeTopicEntry } from '../../src/app/game/topic-entry';

function makeSession(current = true) {
  return {
    isCurrentRequest: vi.fn(() => current),
    markPhase: vi.fn()
  };
}

function makeState() {
  const values: Record<string, any> = {};
  return {
    values,
    state: {
      set: vi.fn((k: string, v: any) => { values[k] = v; }),
      applyScales: vi.fn()
    }
  };
}

const topic = { id: 'zh-words', key: 'words' };
const level = { manifestLevel: 2, levelId: 'zh-words-lv2' };
const plan = {
  isMath: false, lang: 'zh', key: 'words', id: 'zh-words',
  isPairRelationTopic: false, pairRelation: 'antonym', sourceKey: 'words',
  metaLang: 'zh', metaKey: 'words', levelNum: 2, random: false,
  totalLevels: 5, playMode: null, mode: null, pairMode: null
} as any;

describe('finalizeTopicEntry', () => {
  it('marks stale requests cancelled before start', () => {
    const session = makeSession(false);
    const { state } = makeState();
    const startGame = vi.fn(() => true);
    const levelSelection = { set: vi.fn() };
    const trace = { id: 1 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 1,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [{ text: 'A' }],
      state,
      levelSelection,
      startGame
    });
    expect(ok).toBe(false);
    expect(session.markPhase).toHaveBeenCalledWith(trace, 'cancelled', 'superseded-before-start');
    expect(startGame).not.toHaveBeenCalled();
    expect(state.set).not.toHaveBeenCalled();
  });

  it('stores next topic, marks starting, and returns started=true', () => {
    const session = makeSession(true);
    const { state, values } = makeState();
    const startGame = vi.fn(() => true);
    const levelSelection = { set: vi.fn() };
    const trace = { id: 2 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 2,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [{ text: 'A' }],
      state,
      levelSelection,
      startGame
    });
    expect(ok).toBe(true);
    expect(values.currentTopic).toMatchObject({ id: 'zh-words', key: 'words', lang: 'zh', level: 2, items: [{ text: 'A' }] });
    expect(values.language).toBe('zh');
    expect(levelSelection.set).toHaveBeenCalledWith('zh-words-lv2');
    expect(state.applyScales).toHaveBeenCalledOnce();
    expect(session.markPhase.mock.calls).toEqual([
      [trace, 'starting'],
      [trace, 'started', null]
    ]);
  });

  it('marks start-exited when startGame rejects', () => {
    const session = makeSession(true);
    const { state } = makeState();
    const startGame = vi.fn(() => false);
    const trace = { id: 3 };
    const ok = finalizeTopicEntry({
      topicSession: session as any,
      requestId: 3,
      requestTrace: trace,
      topic,
      level,
      plan,
      items: [],
      state,
      levelSelection: null,
      startGame
    });
    expect(ok).toBe(false);
    expect(session.markPhase.mock.calls).toEqual([
      [trace, 'starting'],
      [trace, 'start-exited', 'start-rejected']
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/topic-entry.test.ts`
Expected: FAIL because `src/app/game/topic-entry.ts` / `finalizeTopicEntry` does not exist.

- [ ] **Step 3: Implement `finalizeTopicEntry`**

Create `src/app/game/topic-entry.ts`:

```ts
import { buildNextTopic, computeSelectionId } from './topic-plan';
import type { TopicEntryPlan } from './topic-plan';
import type { TopicSession } from './topic-session';

export function finalizeTopicEntry(ctx: {
  topicSession: Pick<TopicSession, 'isCurrentRequest' | 'markPhase'>;
  requestId: number;
  requestTrace: any;
  topic: any;
  level: any;
  plan: TopicEntryPlan;
  items: any[];
  state: { set: (key: string, value: any) => void; applyScales: () => void };
  levelSelection: { set?: (id: string) => void } | null;
  startGame: () => any;
}): boolean {
  const { topicSession, requestId, requestTrace, topic, level, plan, items, state, levelSelection, startGame } = ctx;
  if (!topicSession.isCurrentRequest(requestId)) {
    topicSession.markPhase(requestTrace, 'cancelled', 'superseded-before-start');
    return false;
  }
  const nextTopic = buildNextTopic(topic, plan, items);
  state.set('currentTopic', nextTopic);
  state.set('language', nextTopic.lang);
  const selId = computeSelectionId(plan, level);
  if (levelSelection && levelSelection.set) levelSelection.set(selId);
  state.applyScales();
  topicSession.markPhase(requestTrace, 'starting');
  const started = startGame() !== false;
  topicSession.markPhase(requestTrace, started ? 'started' : 'start-exited', started ? null : 'start-rejected');
  return started;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/topic-entry.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Wire into game.js and main.ts**

Modify `src/main.ts`:
- add import: `import { finalizeTopicEntry } from './app/game/topic-entry';`
- add registration: `App.register('topicEntry', (exports: any) => Object.assign(exports, { finalizeTopicEntry }));`

Modify `js/game.js` in `enterTopic` tail (replace the inline stale-check/build/set/start/mark block) with:

```js
            const topicEntry = App.get('topicEntry');
            if (!topicEntry || !topicEntry.finalizeTopicEntry) {
                console.error('[game] topicEntry not available');
                return false;
            }
            return topicEntry.finalizeTopicEntry({
                topicSession,
                requestId,
                requestTrace,
                topic,
                level,
                plan,
                items,
                state,
                levelSelection,
                startGame: () => exports.startGame()
            });
```

Keep the dialogue lazy-load, `beginTopicRequest`, `planTopicEntry`, and `resolveTopicItems` blocks unchanged.

- [ ] **Step 6: Run focused behavior checks**

Run: `node --test tests/topic-loading.test.mjs`
Expected: PASS (8 tests).

Run: `npm run typecheck && node scripts/check-deps.cjs --strict`
Expected: exit 0.

- [ ] **Step 7: Run full verification**

Run: `npm run verify`
Expected: exit 0; lint 0 errors / <=403 warnings; domain tests include the new topic-entry test.

- [ ] **Step 8: Commit**

```bash
git add src/app/game/topic-entry.ts tests/unit/topic-entry.test.ts js/game.js src/main.ts docs/superpowers/specs/2026-12-17-topic-entry-finalize-design.md docs/superpowers/plans/2026-12-17-topic-entry-finalize-plan.md
git commit -m "refactor(game): extract topic entry finalization"
```
