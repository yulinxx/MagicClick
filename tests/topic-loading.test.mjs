import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
const noop = () => {};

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
            $: () => null
        },
        config: { TARGET_TOTAL: 20, MIN_TARGET_TOTAL: 20, STAR_RULES: [] },
        state,
        events: { EVENTS: {} },
        spawn: {},
        effects: {},
        audio: {},
        ui,
        modes: {},
        orderedRound: { clear: noop },
        utilsGame: {},
        fighter: {},
        levels: {},
        hints: {},
        content: { repository: repo },
        rushTimer: { clear: noop },
        teardown,
        progress: { recordResult: (...args) => recordResults.push(args) },
        math: { teardown: noop }
    };
    const factories = {};
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name] || null; }
    };
    // eslint-disable-next-line no-eval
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
    // eslint-disable-next-line no-eval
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
