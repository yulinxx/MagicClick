import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGameplayCore } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 用最小 App 环境加载 modes.js / modes-static.js 的 IIFE，
 * 验证「日常口语英文不逐字母出现，按有意义的词块拆分」。
 */
function loadModes(lang, { withStatic = true } = {}) {
    const modules = {};
    const factories = {};
    const stateStore = {
        language: lang,
        currentTopic: { id: 'en-sentences', type: 'sentence' },
        currentTarget: { text: 'Goodbye' },
        playStyle: 'dynamic',
        // 显式声明动态拼句：有序主题的呈现方式由 orderedStyle 决定，不再依赖「静态内核缺失」的兜底。
        orderedStyle: 'dynamic'
    };
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (name === 'state') return state;
            if (name === 'utils') return utils;
            if (!modules[name] && factories[name]) {
                modules[name] = {};
                factories[name](modules[name], App);
            }
            return modules[name];
        }
    };
    const state = {
        get: k => stateStore[k],
        set: (k, v) => { stateStore[k] = v; },
        all: () => stateStore
    };
    const utils = { shuffle: a => a, randPick: a => a[0] };
    const sandbox = {
        App, state, utils,
        window: { __gameplayCore: loadGameplayCore(key => stateStore[key]) },
        document: undefined,
        console,
        Math, Date, Set, Map, Array, String, Object, Number, JSON, RegExp, Boolean,
        requestAnimationFrame: () => {}
    };
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);
    const files = withStatic
        ? ['js/ordered-round.js', 'js/modes.js', 'js/modes-static.js']
        : ['js/ordered-round.js', 'js/modes.js'];
    for (const file of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf-8'), ctx, { filename: file });
    }
    // vm 沙箱里的数组原型与宿主不同，转成宿主数组再做 deepStrictEqual
    const hostArr = v => Array.from(v);
    const modes = App.get('modes');
    const staticModes = App.get('staticModes');
    // initForTarget 用真实目标对象，验证题面/槽位一条链
    const target = { text: 'Goodbye' };
    const topic = { id: 'en-sentences', type: 'sentence', items: [target, { text: 'Hello' }, { text: 'Good morning' }] };
    modes.initForTarget(target, topic);
    const hostModes = {
        splitEnglishChunks: w => hostArr(modes.splitEnglishChunks(w)),
        splitBuildTokens: t => hostArr(modes.splitBuildTokens(t)),
        lastPhraseChars: () => hostArr(App.get('orderedRound').current().expected),
        lastBuildTokens: () => hostArr(App.get('orderedRound').current().lines[0].tokens)
    };
    const hostStatic = { splitTokens: t => hostArr(staticModes.splitTokens(t)) };
    return { modes: hostModes, staticModes: hostStatic };
}

test('Goodbye 按复合词块拆成 Good + bye，绝不逐字母', () => {
    const { modes } = loadModes('en');
    assert.deepEqual(modes.splitEnglishChunks('Goodbye'), ['Good', 'bye']);
    assert.deepEqual(modes.splitBuildTokens('Goodbye'), ['Good', 'bye']);
});

test('build.init 后 Goodbye 槽位就是 Good / bye 两块（题面仍读整词）', () => {
    // 只加载 modes.js：不注册 static-order，保证 resolve 走动态 build
    const { modes } = loadModes('en', { withStatic: false });
    assert.deepEqual(modes.lastPhraseChars(), ['Good', 'bye']);
    assert.deepEqual(modes.lastBuildTokens(), ['Good', 'bye']);
});

test('无空格普通英文词整词一块，不逐字母（Hello）', () => {
    const { modes } = loadModes('en');
    assert.deepEqual(modes.splitEnglishChunks('Hello'), ['Hello']);
    assert.deepEqual(modes.splitBuildTokens('Hello'), ['Hello']);
});

test('英文句子按空格分词，每个词再按词块拆', () => {
    const { modes } = loadModes('en');
    assert.deepEqual(modes.splitBuildTokens('Good morning'), ['Good', 'morning']);
    assert.deepEqual(modes.splitBuildTokens('See you later'), ['See', 'you', 'later']);
});

test('中文仍按字拆（不受英文词块规则影响）', () => {
    const { modes } = loadModes('zh');
    assert.deepEqual(modes.splitBuildTokens('早上好'), ['早', '上', '好']);
});

test('静态排序的英文无空格词同样按词块拆，不逐字母', () => {
    const { staticModes } = loadModes('en');
    assert.deepEqual(staticModes.splitTokens('Goodbye'), ['Good', 'bye']);
    assert.deepEqual(staticModes.splitTokens('Hello'), ['Hello']);
    assert.deepEqual(staticModes.splitTokens('Good morning'), ['Good', 'morning']);
});
