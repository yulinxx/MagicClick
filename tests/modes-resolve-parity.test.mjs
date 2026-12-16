// 运行时适配层与领域解析器的契约测试：
// - modes.resolveMode 不再保留第二套 fallback 规则，必须完全跟随 src/domain 的解析结果；
// - odd 变体的出题（干扰项选择 / 补刷）必须委托给领域层，运行时不重复实现算法。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGameplayCore } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

function loadRuntime(initialState = {}, coreOverrides = {}) {
    const stateData = {
        language: 'zh',
        playStyle: 'dynamic',
        orderedStyle: 'tap',
        playVariant: 'find',
        fighterMode: false,
        currentMode: 'find',
        currentTopic: null,
        currentTarget: null,
        targetSpawnMiss: 0,
        ...initialState
    };
    const state = {
        get: key => stateData[key],
        set: (key, value) => { stateData[key] = value; }
    };
    const baseCore = loadGameplayCore(key => stateData[key]);
    const calls = [];
    const core = new Proxy(baseCore, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function') return value;
            return (...args) => {
                calls.push({ method: prop, args });
                return value.apply(target, args);
            };
        }
    });
    Object.assign(core, coreOverrides);
    const factories = {};
    const modules = {
        state,
        utils: { shuffle: items => items, randPick: items => items[0] },
        screenProbe: { visibleTexts: () => new Set() },
        access: { canUse: () => true }
    };
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (!modules[name] && factories[name]) {
                modules[name] = {};
                factories[name](modules[name], App);
            }
            return modules[name];
        }
    };
    const sandbox = { App, console, __gameplayCore: core };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(read('js/modes.js'), sandbox);
    const modes = {};
    factories.modes(modes, App);
    // 静态 / 对话 / 数学的运行时对象由各自模块注册，这里用最小桩承接 id 映射。
    modes.registerMode({ id: 'static-find' });
    modes.registerMode({ id: 'static-order' });
    modes.registerMode({ id: 'math' });
    modes.registerMode({ id: 'pair-word' });
    modes.registerDialogueResolver(() => ({ id: 'dialogue' }));
    modes.registerStaticResolver(topic => {
        const ordered = !!topic && (topic.type === 'sentence' || topic.type === 'phrase' || topic.type === 'word' || topic.playMode === 'static-order');
        return { id: ordered ? 'static-order' : 'static-find' };
    });
    return { modes, stateData, core, calls };
}

function expectedContext(stateData) {
    return {
        settings: {
            playVariant: stateData.playVariant,
            playStyle: stateData.playStyle,
            orderedStyle: stateData.orderedStyle,
            language: stateData.language
        },
        sessionVariantId: null,
        fighterMode: stateData.fighterMode
    };
}

const charTopic = { id: 'zh-chars', type: 'char', lang: 'zh', items: [{ text: '山' }, { text: '水' }] };
const sentenceTopic = { id: 'en-sentences', type: 'sentence', lang: 'en', items: [{ text: 'Good morning' }] };
const wordTopic = { id: 'zh-words', type: 'word', lang: 'zh', items: [{ text: '朋友' }] };

test('resolveMode 对每个主题/设置组合都跟随领域解析器（无运行时 fallback 规则）', () => {
    const scenarios = [
        { name: '默认认读主题', state: {}, topic: charTopic, expected: 'find' },
        { name: '静态偏好', state: { playStyle: 'static' }, topic: charTopic, expected: 'static-find' },
        { name: '有序主题-点击', state: { orderedStyle: 'tap' }, topic: sentenceTopic, expected: 'static-order' },
        { name: '有序主题-拖拽', state: { orderedStyle: 'drag' }, topic: wordTopic, expected: 'static-order' },
        { name: '有序主题-动态', state: { orderedStyle: 'dynamic' }, topic: sentenceTopic, expected: 'build' },
        { name: '战斗机强制动态', state: { fighterMode: true, playStyle: 'static' }, topic: sentenceTopic, expected: 'build' },
        { name: '数学主题', state: {}, topic: { id: 'math', generator: 'math', type: 'math', items: [] }, expected: 'math' },
        { name: '拼词语主题', state: {}, topic: { id: 'zh-word-pairs', type: 'word-pair', playType: 'word-pair', items: [] }, expected: 'pair-word' },
        { name: '对话主题', state: {}, topic: { id: 'en-dialogue', type: 'dialogue', playType: 'dialogue', items: [] }, expected: 'dialogue' },
        { name: '配对主题', state: {}, topic: { id: 'zh-antonyms', type: 'pair', items: [] }, expected: 'match' },
        { name: '火眼金睛', state: { playVariant: 'odd' }, topic: charTopic, expected: 'odd' },
        { name: '限时冲刺', state: { playVariant: 'rush' }, topic: charTopic, expected: 'rush' },
        { name: '遮遮看-显式覆盖', state: { playVariant: 'peek' }, topic: { ...charTopic, id: 'zh-pinyin' }, expected: 'peek' },
        { name: '遮遮看-静态优先', state: { playVariant: 'peek', playStyle: 'static' }, topic: charTopic, expected: 'peek' }
    ];

    for (const scenario of scenarios) {
        const { modes, stateData } = loadRuntime(scenario.state);
        const runtimeId = modes.resolveMode(scenario.topic).id;
        const domainId = loadGameplayCore(key => stateData[key]).resolveModeId(scenario.topic, expectedContext(stateData));
        assert.equal(domainId, scenario.expected, `${scenario.name}: 领域解析结果`);
        assert.equal(runtimeId, domainId, `${scenario.name}: 运行时必须与领域解析一致`);
    }
});

test('resolveMode 每次都以领域核心为准，不再走旧的 detect() 兜底链', () => {
    const { modes, core, calls } = loadRuntime({ playVariant: 'off' });
    let detected = 0;
    modes.registerMode({ id: 'legacy-probe', detect() { detected++; return true; } });
    const id = modes.resolveMode(charTopic).id;
    assert.equal(id, 'find');
    assert.ok(calls.some(c => c.method === 'resolveModeId'), 'resolveMode 必须调用领域 resolveModeId');
    assert.equal(detected, 0, '运行时不得再用 detect() 自行兜底解析');
    assert.ok(core, 'core 已装配');
});

test('odd 变体的干扰项与补刷全部委托领域层（运行时不保留第二份算法）', () => {
    const target = { text: '山' };
    const decoy = { text: '水' };
    const topic = { id: 'zh-chars', type: 'char', lang: 'zh', items: [target, decoy] };
    const { modes, stateData, calls } = loadRuntime({
        playVariant: 'odd',
        currentTopic: topic,
        currentTarget: target
    });
    const odd = modes.getMode('odd');
    odd.init(target, topic);
    assert.deepEqual(stateData.oddDecoy, decoy, '干扰项来自领域 chooseOddDecoy');
    assert.ok(calls.some(c => c.method === 'chooseOddDecoy'));

    // 目标不在屏上：领域 pickOddSpawn 优先补目标
    const first = odd.pickSpawn();
    assert.deepEqual(first, target);
    assert.equal(stateData.targetSpawnMiss, 0);
    assert.ok(calls.some(c => c.method === 'pickOddSpawn'));

    // 领域核心缺失时必须显式失败，而不是静默退回另一套实现
    const broken = loadRuntime({ playVariant: 'odd' });
    broken.core.resolveModeId = undefined;
    assert.throws(() => broken.modes.resolveMode(charTopic), /resolveModeId is not a function|领域核心/);
});
