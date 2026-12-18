import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
const noop = () => {};

function loadTsModule(relativePath) {
    const source = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020
        }
    }).outputText;
    const mod = { exports: {} };
    const localRequire = (spec) => {
        if (spec.startsWith('.')) {
            const resolved = path.normalize(path.join(path.dirname(path.join(ROOT, relativePath)), spec));
            const withExt = resolved.endsWith('.ts') ? resolved : resolved + '.ts';
            const rel = path.relative(ROOT, withExt);
            return loadTsModule(rel);
        }
        return require(spec);
    };
    new Function('exports', 'module', 'require', output)(mod.exports, mod, localRequire);
    return mod.exports;
}

const topicPlan = loadTsModule('src/app/game/topic-plan.ts');
const topicItems = loadTsModule('src/app/game/topic-items.ts');
const topicEntry = loadTsModule('src/app/game/topic-entry.ts');

function deferred() {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    return { promise, resolve };
}

function createGameHarness(options = {}) {
    const values = {
        language: 'zh',
        pairRelation: 'antonym',
        currentTopic: null,
        correctOnce: 0,
        targetTotal: 20
    };
    const state = {
        get(key) { return values[key]; },
        set(key, value) { values[key] = value; },
        applyScales: noop,
        saveCoins: noop,
        resetForGame: noop
    };
    const requests = new Map();
    const repo = {
        topicMeta: () => null,
        level(lang, key, level) {
            const request = deferred();
            requests.set(`${key}-${level}`, request);
            return request.promise;
        }
    };
    const recordResults = [];
    const toasts = [];
    const ui = {
        closeLevelPicker: noop,
        hideOverlays: noop,
        showLanguageMenu: noop,
        showLevelToast: text => toasts.push(text),
        cancelSettingsPause: noop
    };
    const teardown = {
        stopGameSurface: noop,
        clearGameSkin: noop,
        clearPhraseUi: noop,
        clearLevelToast: noop,
        hideOverlays: noop
    };
    const modules = {
        utils: {
            langFromId: () => 'zh',
            keyFromId: id => String(id).replace(/^zh-/, ''),
            qsa: () => [],
            $: () => null,
            shuffle: arr => arr,
            randPick: arr => arr && arr[0]
        },
        config: { TARGET_TOTAL: 20, MIN_TARGET_TOTAL: 20, STAR_RULES: [], SKINS: [] },
        state,
        events: { EVENTS: { GAME_START: 'game:start' }, emit: noop },
        spawn: { startContinuousSpawn: noop, reflowVisible: noop, expireCurrentChoices: noop, promoteCurrentNeed: noop, applySkinDecor: noop },
        effects: {},
        audio: { setSoundPack: noop },
        ui: Object.assign(ui, { updateGameDisplay: noop, showScreen: noop, updateCoinDisplay: noop, syncLevelSwitch: noop, setGameLevelSwitchVisible: noop }),
        modes: { beginVariantSession: noop, resolveModeId: () => 'find', currentVariantId: () => 'find', getVariantMeta: () => null, initForTarget: noop },
        orderedRound: { clear: noop },
        utilsGame: { updateBuildHints: noop },
        fighter: { disable: noop, init: noop },
        levels: {},
        hints: { currentLevelNumber: () => 1, showHint: noop, hideHint: noop },
        content: { repository: repo },
        topicPlan,
        topicItems,
        topicEntry,
        rushTimer: { clear: noop, start: noop },
        teardown: Object.assign({}, teardown, { clearRunFx: noop, teardownMath: noop, disableFighter: noop }),
        progress: { recordResult: (...args) => recordResults.push(args) },
        math: { teardown: noop, startSession: noop },
        gameFonts: { applyRandomGameFont: noop },
        skinPicker: { pickSkinForRound: () => null },
        startPrep: null,
        levelSelection: { get: () => null, set: noop },
        gameFlow: {
            runStartGame(ctx) {
                if (ctx.topicSessionInvalidate) ctx.topicSessionInvalidate('start-game');
                try { ctx.rushTimer && ctx.rushTimer.clear && ctx.rushTimer.clear(); } catch (_e) { /* ignore */ }
                try { ctx.teardown && ctx.teardown.stopGameSurface && ctx.teardown.stopGameSurface({ /* ignore */ }); } catch (_e) { /* ignore */ }
                try { ctx.newSession && ctx.newSession(); } catch (_e) { /* ignore */ }
                try { ctx.ui && ctx.ui.cancelSettingsPause && ctx.ui.cancelSettingsPause(); } catch (_e) { /* ignore */ }
                const _topic0 = ctx.state.get('currentTopic');
                if (!_topic0 || !Array.isArray(_topic0.items) || _topic0.items.length === 0) {
                    if (ctx.exitForEmptyQuestions) ctx.exitForEmptyQuestions();
                    return false;
                }
                ctx.state.resetForGame();
                try { ctx.App.get('orderedRound')?.clear?.(); } catch (_e) { /* ignore */ }
                ctx.state.set('fighterMode', false);
                try { ctx.App.get('fighter')?.disable?.(); } catch (_e) { /* ignore */ }
                ctx.state.set('gameActive', true);
                ctx.state.set('paused', false);
                ctx.state.set('correctOnce', 0);
                ctx.state.set('wrongAttempts', 0);
                ctx.state.set('streak', 0);
                ctx.state.set('maxStreak', 0);
                ctx.state.set('targetPool', []);
                ctx.state.set('targetSpawnMiss', 0);
                ctx.state.set('skipCount', 0);
                const topic = ctx.state.get('currentTopic');
                const isMathTopic = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
                const math = ctx.App.get('math');
                if (isMathTopic) { try { math && math.startSession && math.startSession(topic); } catch (_e) { /* ignore */ } }
                else { try { math && math.teardown && math.teardown(); } catch (_e) { /* ignore */ } }
                const items = Array.isArray(topic.items) ? [...topic.items] : [];
                ctx.state.set('gameItems', items);
                ctx.state.set('targetPool', [...items]);
                try { ctx.teardown && ctx.teardown.hideOverlays && ctx.teardown.hideOverlays(); } catch (_e) { /* ignore */ }
                try { ctx.teardown && ctx.teardown.clearPhraseUi && ctx.teardown.clearPhraseUi(); } catch (_e) { /* ignore */ }
                try { ctx.App.get('gameFonts')?.applyRandomGameFont?.(); } catch (_e) { /* ignore */ }
                try { ctx.modes && ctx.modes.beginVariantSession && ctx.modes.beginVariantSession(); } catch (_e) { /* ignore */ }
                try { ctx.state.set('currentMode', ctx.modes && ctx.modes.resolveModeId ? ctx.modes.resolveModeId(topic) : 'find'); } catch (_e) { /* ignore */ }
                try { if (ctx.applySkin) ctx.applySkin(null); } catch (_e) { /* ignore */ }
                try { ctx.ui && ctx.ui.updateGameDisplay && ctx.ui.updateGameDisplay(); } catch (_e) { /* ignore */ }
                try { ctx.ui && ctx.ui.showScreen && ctx.ui.showScreen('game-screen'); } catch (_e) { /* ignore */ }
                try { ctx.ui && ctx.ui.updateCoinDisplay && ctx.ui.updateCoinDisplay(); } catch (_e) { /* ignore */ }
                try { if (ctx.pickNewTarget) ctx.pickNewTarget(); } catch (_e) { /* ignore */ }
                try { ctx.ui && ctx.ui.syncLevelSwitch && ctx.ui.syncLevelSwitch(); } catch (_e) { /* ignore */ }
                try { ctx.hud && ctx.hud.sync && ctx.hud.sync(); } catch (_e) { /* ignore */ }
                try { ctx.events && ctx.events.emit && ctx.events.emit(ctx.events.EVENTS && ctx.events.EVENTS.GAME_START); } catch (_e) { /* ignore */ }
                return true;
            }
        }
    };
    const factories = {};
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name] || null; }
    };
    eval(gameSource);
    const game = {};
    factories.game(game, App);
    const starts = [];
    const originalStart = game.startGame;
    game.startGame = () => {
        starts.push(values.currentTopic && values.currentTopic.id);
        if (options.realStart) return originalStart();
        return true;
    };
    return { game, values, requests, starts, recordResults, toasts };
}

function topic(id) {
    return { id: `zh-${id}`, key: id, lang: 'zh', items: [{ text: id }] };
}

test('enterTopic ignores an older request that resolves after the latest selection', async () => {
    const env = createGameHarness();
    const first = env.game.enterTopic(topic('first'), { level: 1 });
    const second = env.game.enterTopic(topic('second'), { level: 1 });

    env.requests.get('second-1').resolve({ items: [{ text: 'second-loaded' }] });
    assert.equal(await second, true);
    assert.deepEqual(env.starts, ['zh-second']);

    env.requests.get('first-1').resolve({ items: [{ text: 'first-loaded' }] });
    assert.equal(await first, false);
    assert.deepEqual(env.starts, ['zh-second'], '旧请求不能再次开局');
    assert.equal(env.values.currentTopic.id, 'zh-second');
    assert.equal(env.values.currentTopic.items[0].text, 'second-loaded');
});

test('exit invalidates an in-flight topic request and prevents re-entering the game', async () => {
    const env = createGameHarness();
    const entering = env.game.enterTopic(topic('exit'), { level: 1 });
    assert.equal(env.game.getTopicRequestDiagnostics().phase, 'loading');
    env.game.exitGame();
    assert.equal(env.game.getTopicRequestDiagnostics().phase, 'cancelled');
    assert.equal(env.game.getTopicRequestDiagnostics().reason, 'exit-game');

    env.requests.get('exit-1').resolve({ items: [{ text: 'late' }] });
    assert.equal(await entering, false);
    assert.deepEqual(env.starts, []);
    assert.equal(env.values.currentTopic, null);
});

test('menu invalidation records why a delayed topic entry was cancelled', async () => {
    const env = createGameHarness();
    const entering = env.game.enterTopic(topic('numbers'), { level: 1 });
    const requestId = env.game.getTopicRequestDiagnostics().id;

    env.game.invalidateTopicRequests('menu:math');
    const cancelled = env.game.getTopicRequestDiagnostics();
    assert.equal(cancelled.id, requestId);
    assert.equal(cancelled.phase, 'cancelled');
    assert.equal(cancelled.reason, 'menu:math');
    assert.ok(cancelled.finishedAt >= cancelled.startedAt);

    env.requests.get('numbers-1').resolve({ items: [{ text: '1' }] });
    assert.equal(await entering, false);
    assert.deepEqual(env.starts, []);
});

test('a successful delayed entry is diagnosable as started', async () => {
    const env = createGameHarness();
    const entering = env.game.enterTopic(topic('numbers'), { level: 1 });
    env.requests.get('numbers-1').resolve({ items: [{ text: '1' }] });

    assert.equal(await entering, true);
    const request = env.game.getTopicRequestDiagnostics();
    assert.equal(request.topicId, 'zh-numbers');
    assert.equal(request.phase, 'started');
    assert.equal(request.reason, null);
    assert.ok(request.finishedAt >= request.startedAt);
});

test('a rejected game start is not reported as a successful topic entry', async () => {
    const env = createGameHarness();
    env.game.startGame = () => false;
    const entering = env.game.enterTopic(topic('empty-start'), { level: 1 });
    env.requests.get('empty-start-1').resolve({ items: [{ text: '1' }] });

    assert.equal(await entering, false);
    const request = env.game.getTopicRequestDiagnostics();
    assert.equal(request.phase, 'start-exited');
    assert.equal(request.reason, 'start-rejected');
    assert.ok(request.finishedAt >= request.startedAt);
});

test('empty review pool exits without recording a fake perfect result', () => {
    const env = createGameHarness({ realStart: true });
    env.values.currentTopic = {
        id: 'zh-math-review',
        reviewMode: true,
        items: []
    };

    env.game.startGame();

    assert.equal(env.recordResults.length, 0);
    assert.equal(env.toasts.length, 1);
    assert.match(env.toasts[0], /No review questions/);
    assert.equal(env.values.gameActive, false);
});

test('direct endGame cannot record an unanswered incomplete session as a perfect score', () => {
    const env = createGameHarness({ realStart: true });
    env.values.currentTopic = { id: 'zh-empty', items: [] };
    env.values.currentLevelId = 'zh-empty-lv1';
    env.values.correctOnce = 0;

    env.game.endGame();

    assert.equal(env.recordResults.length, 0);
    assert.equal(env.toasts.length, 1);
    assert.match(env.toasts[0], /No questions/);
});

function loadMathTopics(reviewList) {
    const modules = {
        state: { get: key => (key === 'speakGender' ? 'female' : null), set: noop },
        utils: {},
        progress: {
            getMathReview: () => reviewList,
            getMathReviewCount: () => reviewList.filter(rec => rec && rec.question).length,
            getMathDaily: () => null
        },
        modes: {},
        mathGen: {
            MAX_LEVEL: 5,
            levels: () => [],
            buildReviewPool(list) {
                return list.filter(rec => rec && rec.question).map(rec => ({ ...rec.question, review: true }));
            }
        },
        content: { repository: { topicMeta: () => null } }
    };
    const factories = {};
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name] || null; }
    };
    eval(fs.readFileSync(path.join(ROOT, 'js', 'math.js'), 'utf8'));
    const math = {};
    factories.math(math, App);
    return math.listTopics();
}

test('math review entry counts only records that can produce a question', () => {
    const legacy = { id: 'legacy', prompt: '2+2=?' };
    const valid = { id: 'valid', question: { text: '1+1=?', key: 'valid' } };

    const emptyTopics = loadMathTopics([legacy]);
    assert.equal(emptyTopics.some(topic => topic.id === 'zh-math-review'), false);

    const topics = loadMathTopics([legacy, valid]);
    const review = topics.find(topic => topic.id === 'zh-math-review');
    assert.ok(review);
    assert.equal(review.badge, '1 道待复习');
    assert.equal(review.mathLevels[0].count, 1);
});
