import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGameplayCore, createGameActions, bindGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSource = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const noop = () => {};

function createHarness(orderedStyle = 'dynamic') {
    const values = {
        language: 'zh',
        currentTopic: null,
        currentTarget: null,
        playVariant: 'off',
        playStyle: 'dynamic',
        orderedStyle,
        fighterMode: false,
        tradMode: false,
        showPinyin: true,
        showHintAlways: false,
        correctOnce: 0,
        wrongAttempts: 0,
        streak: 0,
        maxStreak: 0,
        targetSpawnMiss: 0
    };
    const state = {
        get(key) { return values[key]; },
        set(key, value) { values[key] = value; },
        all() { return values; },
        addCoins: noop
    };
    const effects = new Proxy({}, {
        get() { return noop; }
    });
    const audio = {
        playSound: noop,
        speakIdiom: noop
    };
    const events = {
        EVENTS: { CORRECT: 'correct', WRONG: 'wrong' },
        emit: noop
    };
    const game = {
        popOutFlying: noop,
        updatePhraseHints: noop,
        updateTargetDisplay: noop,
        showHint: noop,
        lockCurrentTarget: noop,
        runWhenActive: noop
    };
    const actions = createGameActions();
    bindGameActions(actions, game);
    const modules = {
        state,
        effects,
        audio,
        events,
        gameActions: actions,
        game,
        utils: {
            shuffle(items) { return items; },
            randPick(items) { return items[0]; },
            randomizeCase(text) { return text; }
        },
        config: { TARGET_TOTAL: 15 },
        layout: { isPortrait: () => false },
        access: { canUse: () => true },
        screenProbe: { visibleTexts: () => new Set() },
        spawn: { promoteCurrentNeed: noop, requestRefill: noop },
        ui: { updateGameDisplay: noop }
    };
    const factories = {};
    const app = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (!modules[name] && factories[name]) {
                modules[name] = {};
                factories[name](modules[name], app);
            }
            return modules[name] || null;
        }
    };
    const sandbox = {
        App: app,
        window: { __gameplayCore: loadGameplayCore(key => values[key]) },
        console,
        Set,
        Map,
        Array,
        String,
        Object,
        Number,
        JSON,
        RegExp,
        Boolean,
        Math,
        Date
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    for (const file of ['js/ordered-round.js', 'js/modes.js', 'js/utils-game.js', 'js/modes-static.js']) {
        vm.runInContext(readSource(file), sandbox, { filename: file });
    }
    const modes = app.get('modes');
    app.get('utilsGame');
    const staticModes = app.get('staticModes');
    const ordered = app.get('orderedRound');
    return { values, modes, staticModes, ordered, round: () => ordered.current() };
}

function poemTopic() {
    const target = {
        text: '床前明月光。疑是地上霜。',
        lines: ['床前明月光。', '疑是地上霜。'],
        pinyins: ['chuang qian ming yue guang', 'yi shi di shang shuang']
    };
    const other = {
        text: '春眠不觉晓。处处闻啼鸟。',
        lines: ['春眠不觉晓。', '处处闻啼鸟。'],
        pinyins: ['chun mian bu jue xiao', 'chu chu wen ti niao']
    };
    return { id: 'zh-poems', type: 'phrase', lang: 'zh', items: [target, other], target };
}

function enterPoem(harness, topic) {
    harness.values.currentTopic = topic;
    harness.values.currentTarget = topic.target;
    return harness.modes.initForTarget(topic.target, topic);
}

function clickCurrent(harness, text) {
    const verdict = harness.modes.handleClick(null, { _isBuildChar: true }, text);
    if (verdict.handler) verdict.handler(null);
    return verdict;
}

test('static resolver keeps topic language priority for cross-language batches', () => {
    const harness = createHarness('tap');
    harness.values.language = 'zh';
    const topic = { id: 'en-sentences', lang: 'en', type: 'sentence', items: [] };
    assert.equal(harness.modes.resolveMode(topic).id, 'static-order');
});

test('dynamic build keeps the token index after a wrong click and supplies only the current needed token', () => {
    const harness = createHarness('dynamic');
    const topic = poemTopic();
    enterPoem(harness, topic);

    const wrong = clickCurrent(harness, '霜');
    assert.equal(wrong.outcome, 'wrong');
    assert.equal(harness.round().index, 0);
    assert.equal(harness.round().lineIdx, 0);

    const first = harness.modes.pickBatch();
    const needed = first.filter(item => item._isNeed);
    assert.equal(needed.length, 1);
    assert.equal(needed[0].text, '床');

    const correct = clickCurrent(harness, '床');
    assert.equal(correct.outcome, 'correct');
    assert.equal(harness.round().index, 1);
    const nextBatch = harness.modes.pickBatch();
    assert.equal(nextBatch.filter(item => item._isNeed).length, 1);
    assert.equal(nextBatch.find(item => item._isNeed).text, '前');
});

test('dynamic poem advances one line without awarding the whole target, then reinitializes cleanly', () => {
    const harness = createHarness('dynamic');
    const topic = poemTopic();
    enterPoem(harness, topic);

    for (const expected of ['床', '前', '明', '月', '光']) {
        const before = {
            expected,
            current: harness.round().expected[harness.round().index],
            line: harness.round().lineIdx,
            index: harness.round().index
        };
        const verdict = clickCurrent(harness, expected);
        assert.equal(verdict.outcome, 'correct', JSON.stringify(before));
    }

    assert.equal(harness.round().lineIdx, 1);
    assert.deepEqual(plain(harness.round().expected), ['疑', '是', '地', '上', '霜']);
    assert.deepEqual(plain(harness.round().expectedPinyins), ['yi', 'shi', 'di', 'shang', 'shuang']);
    assert.equal(harness.round().index, 0);
    assert.equal(harness.values.correctOnce, 0);

    const nextTarget = { text: '日出' };
    const nextTopic = { id: 'zh-phrases', type: 'phrase', lang: 'zh', items: [nextTarget] };
    harness.values.currentTarget = nextTarget;
    harness.modes.initForTarget(nextTarget, nextTopic);
    assert.equal(harness.round().lineIdx, 0);
    assert.equal(harness.round().index, 0);
    assert.deepEqual(plain(harness.round().expected), ['日', '出']);
    assert.equal(harness.round().lines.length, 1);
});

test('completing a single-line target closes the round and stops exposing a current token', () => {
    const harness = createHarness('dynamic');
    const target = { text: '日出' };
    const topic = { id: 'zh-phrases', type: 'phrase', lang: 'zh', items: [target] };
    harness.values.currentTopic = topic;
    harness.values.currentTarget = target;
    harness.modes.initForTarget(target, topic);

    clickCurrent(harness, '日');
    assert.equal(harness.round().done, false);
    clickCurrent(harness, '出');

    assert.equal(harness.round().done, true);
    assert.equal(harness.round().index, 2);
    assert.equal(harness.ordered.currentToken(), null);
    assert.equal(harness.ordered.currentPinyin(), '');
    assert.equal(harness.values.correctOnce, 1);
});

test('static poem advanceLine is the only line transition and resets when a new target initializes', () => {
    const harness = createHarness('drag');
    const topic = poemTopic();
    const mode = enterPoem(harness, topic);
    assert.equal(mode.id, 'static-order');

    let order = harness.staticModes.getOrderData();
    assert.equal(order.isPoem, true);
    assert.equal(order.lineIdx, 0);
    assert.equal(order.done, false);
    assert.deepEqual(plain(order.expected), ['床', '前', '明', '月', '光']);

    assert.equal(harness.staticModes.advanceLine(), false);
    order = harness.staticModes.getOrderData();
    assert.equal(order.lineIdx, 1);
    assert.equal(order.done, false);
    assert.deepEqual(plain(order.expected), ['疑', '是', '地', '上', '霜']);

    assert.equal(harness.staticModes.advanceLine(), true);
    order = harness.staticModes.getOrderData();
    assert.equal(order.done, true);
    assert.equal(order.lineIdx, 2);

    enterPoem(harness, topic);
    order = harness.staticModes.getOrderData();
    assert.equal(order.lineIdx, 0);
    assert.equal(order.done, false);
    assert.equal(harness.round().index, 0);
});

test('dynamic and static poem line definitions share tokens, text and pinyin before presentation-specific truncation', () => {
    const dynamic = createHarness('dynamic');
    const staticHarness = createHarness('tap');
    const topic = poemTopic();
    enterPoem(dynamic, topic);
    enterPoem(staticHarness, topic);

    const dynamicLines = plain(dynamic.round().lines).map(line => ({
        text: line.text,
        tokens: line.tokens,
        pinyins: line.pinyins
    }));
    const staticLines = plain(staticHarness.staticModes.getOrderData().lines).map(line => ({
        text: line.text,
        tokens: line.tokens,
        pinyins: line.pinyins
    }));
    assert.deepEqual(staticLines, dynamicLines);
    assert.deepEqual(dynamicLines.map(line => line.text), ['床前明月光', '疑是地上霜']);
});

test('expired nodes from a previous presentation cannot answer or advance a newly initialized round', () => {
    const harness = createHarness('dynamic');
    const topic = poemTopic();
    enterPoem(harness, topic);
    clickCurrent(harness, '床');

    const nextTarget = { text: '日出' };
    const nextTopic = { id: 'zh-phrases', type: 'phrase', lang: 'zh', items: [nextTarget] };
    harness.values.currentTarget = nextTarget;
    harness.modes.initForTarget(nextTarget, nextTopic);

    const expiredElement = {
        classList: {
            contains(name) { return name === 'target-expired'; }
        }
    };
    const verdict = harness.modes.handleClick(expiredElement, { _isNeed: true }, '日');
    assert.equal(verdict.outcome, 'ignore');
    assert.equal(verdict.handler, null);
    assert.equal(harness.round().index, 0);
    assert.deepEqual(plain(harness.round().expected), ['日', '出']);
    assert.equal(harness.values.correctOnce, 0);
});

test('word-topic cards keep one token and the complete pinyin in both presentations', () => {
    const target = { text: '妈妈', pinyin: 'mā ma' };
    const topic = { id: 'zh-words', type: 'word', lang: 'zh', items: [target, { text: '爸爸', pinyin: 'bà ba' }] };
    const dynamic = createHarness('dynamic');
    const staticHarness = createHarness('tap');

    dynamic.values.currentTopic = topic;
    dynamic.values.currentTarget = target;
    dynamic.modes.initForTarget(target, topic);
    staticHarness.values.currentTopic = topic;
    staticHarness.values.currentTarget = target;
    staticHarness.modes.initForTarget(target, topic);

    assert.deepEqual(plain(dynamic.round().expected), ['妈妈']);
    assert.deepEqual(plain(dynamic.round().expectedPinyins), ['mā ma']);
    assert.deepEqual(plain(staticHarness.staticModes.getOrderData().expected), ['妈妈']);
    assert.deepEqual(plain(staticHarness.staticModes.getOrderData().expectedPinyins), ['mā ma']);
});

test('static non-poem targets keep whole-item tokenization for poem candidates in mixed topics', () => {
    const harness = createHarness('tap');
    const target = { text: '日出' };
    const poem = {
        text: '春眠不觉晓。处处闻啼鸟。',
        lines: ['春眠不觉晓。', '处处闻啼鸟。'],
        pinyins: ['chun mian bu jue xiao', 'chu chu wen ti niao']
    };
    const topic = { id: 'zh-mixed', type: 'phrase', lang: 'zh', items: [target, poem] };
    harness.values.currentTopic = topic;
    harness.values.currentTarget = target;

    harness.modes.initForTarget(target, topic);

    const candidates = plain(harness.staticModes.getOrderData().candidates);
    assert.ok(candidates.some(candidate => candidate.text === '。'));
});

test('static-order candidates adapt to short and long lines without losing interference', () => {
    const harness = createHarness('tap');
    const count = (tokens, available = 20) => harness.staticModes.distractorCount(tokens, available);

    assert.equal(count(2), 4, '两词句补到 6 个');
    assert.equal(count(4), 2, '四词句补到 6 个');
    assert.equal(count(6), 2, '六词句仍保留 2 个干扰项');
    assert.equal(count(10), 2, '十词句保留 2 个干扰项');
    assert.equal(count(11), 1, '总数封顶 12');
    assert.equal(count(12), 0, '答案已满 12 个时不补');
    assert.equal(count(2, 1), 1, '候选不足时按实际数量补');
});
