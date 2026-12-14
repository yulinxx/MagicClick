import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeApp(modules = {}) {
    const app = {
        register(name, factory) { this.factories[name] = factory; },
        get(name) { return modules[name]; },
        factories: {},
    };
    return app;
}

function loadRender(values = {}) {
    const state = {
        get(key) { return values[key]; },
    };
    const app = makeApp({ state });
    const sandbox = { App: app, window: {}, console };
    sandbox.window = sandbox;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/render.js'), 'utf8'), sandbox);
    const render = {};
    app.factories.render(render);
    return render;
}

function loadHints(values = {}, classes = new Set(['hint-hidden'])) {
    const state = {
        get(key) { return values[key]; },
    };
    const targetDisplay = {
        classList: {
            add(name) { classes.add(name); },
            remove(name) { classes.delete(name); },
        },
    };
    const app = makeApp({
        state,
        gameActions: createGameActions(),
        utils: { $(id) { return id === 'target-display' ? targetDisplay : null; } },
        staticLayout: { relayout() {} },
        utilsGame: { positionBuildHint() {} },
        modes: {
            // 与运行时模式声明保持一致，避免提示测试依赖具体源码分支。
            getCapability(namespace) {
                if (namespace === 'presentation') {
                    return { persistentHint: values.currentMode === 'math' || values.currentMode === 'pair-word' };
                }
                return {};
            }
        },
    });
    const sandbox = {
        App: app,
        window: {},
        console,
        requestAnimationFrame(fn) { fn(); },
    };
    sandbox.window = sandbox;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/hints.js'), 'utf8'), sandbox);
    const hints = {};
    app.factories.hints(hints, app);
    return { hints, classes };
}

test('显示拼音：中文泡泡 / 汉字卡 / 题面 / 拼句均受 showPinyin 控制', () => {
    const item = { text: '太阳', pinyin: 'tài yáng' };
    const on = loadRender({ language: 'zh', showPinyin: true });
    const off = loadRender({ language: 'zh', showPinyin: false });

    const bubbleOn = on.bubbleLabelHTML(item, '太阳');
    const bubbleOff = off.bubbleLabelHTML(item, '太阳');
    assert.match(bubbleOn, /bubble-ruby-pinyin-item/);
    assert.match(bubbleOn, /tài/);
    assert.match(bubbleOn, /yáng/);
    // 两排结构：上排拼音、下排汉字，且每个拼音与下方汉字逐列对齐
    assert.ok(bubbleOn.indexOf('class="bubble-ruby-pinyin"') < bubbleOn.indexOf('class="bubble-ruby-chars"'),
        '拼音排应在汉字排之前');
    assert.match(bubbleOn, /--ruby-cols:2/);
    assert.doesNotMatch(bubbleOff, /bubble-ruby-pinyin-item/);
    assert.match(bubbleOff, /太阳/);

    const hanziOn = on.renderHanziWithPinyin('太', 'tài');
    const hanziOff = off.renderHanziWithPinyin('太', 'tài');
    assert.match(hanziOn, /hanzi-pinyin/);
    assert.doesNotMatch(hanziOff, /hanzi-pinyin/);
    assert.match(hanziOff, /hanzi-char/);

    const rubyOn = on.makeRuby('太', 'tài');
    const rubyOff = off.makeRuby('太', 'tài');
    assert.match(rubyOn, /<rt>tài<\/rt>/);
    assert.doesNotMatch(rubyOff, /<rt>/);
    assert.match(rubyOff, /太/);

    const promptOn = on.pairWordPromptHTML(['太', '阳'], ['tài', 'yáng'], [0]);
    const promptOff = off.pairWordPromptHTML(['太', '阳'], ['tài', 'yáng'], [0]);
    assert.match(promptOn, /<rt>tài<\/rt>/);
    assert.doesNotMatch(promptOff, /<rt>/);
    assert.match(promptOff, /pair-word-placeholder/);

    assert.equal(on.displayPinyin(item), 'tài yáng');
    assert.equal(off.displayPinyin(item), '');
});

test('游戏背景：少量可复用动态表情分布在左下 / 中间 / 右侧，不拦截交互', () => {
    const render = loadRender({});
    const html = render.ambientDecorHTML();
    const count = (html.match(/class="ambient-emoji"/g) || []).length;
    assert.ok(count >= 4 && count <= 8, `ambient count ${count}`);
    assert.match(html, /data-slot="bottom-left"/);
    assert.match(html, /data-slot="middle"/);
    assert.match(html, /data-slot="middle-right"|data-slot="right-middle"/);
    assert.match(html, /data-slot="bottom-right"/);
    assert.match(html, /😊/);
    assert.doesNotMatch(html, /<script|javascript:/i);
});

test('单词显示中文：showWordZh 开关控制真实中文释义，不伪造译文', () => {
    const item = { text: 'cat', zh: '猫', emoji: '🐱' };
    const on = loadRender({ language: 'en', showWordZh: true });
    const off = loadRender({ language: 'en', showWordZh: false });

    assert.match(on.bubbleLabelHTML(item, 'cat'), /word-zh[^>]*>猫/);
    assert.doesNotMatch(off.bubbleLabelHTML(item, 'cat'), /word-zh/);
    assert.match(on.bubbleLabelHTML(item, 'cat'), /cat/);
    assert.doesNotMatch(on.bubbleLabelHTML({ text: 'x' }, 'x'), /word-zh/);

    const aliases = loadRender({ language: 'en', showWordZh: true });
    assert.match(aliases.bubbleLabelHTML({ text: 'cat', meaningZh: '猫' }, 'cat'), /word-zh[^>]*>猫/);
});

test('重开本关不重置发音音色设置值（兼容旧存档）', () => {
    const app = {
        factories: {},
        register(name, factory) { this.factories[name] = factory; },
        get(name) {
            // state.js 依赖 events 模块（事件常量表），这里提供最小可用实现
            if (name === 'events') return { emit() {}, on() {}, off() {}, EVENTS: {} };
            return null;
        },
    };
    const sandbox = { App: app, document: { documentElement: { style: { setProperty() {} } } }, console };
    sandbox.window = sandbox;
    sandbox.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/state.js'), 'utf8'), sandbox);
    const state = {};
    app.factories.state(state, app);
    state.set('speakGender', 'male');
    state.resetForGame();
    assert.equal(state.get('speakGender'), 'male');
});

test('resetForGame 为每局创建独立的数组和对象，不回灌上一局的飞行节点', () => {
    const app = {
        factories: {},
        register(name, factory) { this.factories[name] = factory; },
        get(name) {
            if (name === 'events') return { emit() {}, on() {}, off() {}, EVENTS: {} };
            return null;
        },
    };
    const sandbox = { App: app, document: { documentElement: { style: { setProperty() {} } } }, console };
    sandbox.window = sandbox;
    sandbox.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/state.js'), 'utf8'), sandbox);
    const state = {};
    app.factories.state(state, app);

    state.resetForGame();
    const staleNode = { dataset: { flyId: 'stale' }, isConnected: false };
    state.all().flyingElements.push(staleNode);
    state.set('customRuntimeQueue', [{ text: 'old-answer' }]);
    state.resetForGame();

    assert.equal(state.all().flyingElements.includes(staleNode), false);
    assert.equal(state.get('customRuntimeQueue'), undefined, '未声明的运行时临时键也不能跨局残留');
    state.all().flyingElements.push({ dataset: { flyId: 'current' } });
    const nextFlying = state.all().flyingElements;
    state.resetForGame();
    assert.equal(nextFlying.includes(staleNode), false);
    assert.equal(state.all().flyingElements.includes(staleNode), false);
});

test('题面常显：开启后 find / match / pair-word / 拼句 / 静态与高等级题目都保持题面', () => {
    for (const mode of ['find', 'odd', 'rush', 'match', 'pair-word', 'build', 'static-find', 'static-order']) {
        const classes = new Set(['hint-hidden']);
        const { hints } = loadHints({
            showHintAlways: true,
            currentMode: mode,
            currentLevelId: 'zh-chars-lv10',
            currentTopic: { id: 'zh-chars', manifestLevel: 10 },
        }, classes);
        hints.showHint();
        assert.equal(classes.has('hint-hidden'), false, `${mode} should show target`);
    }
});

test('题面常显：关闭后高等级题目仍可隐藏；数学题面始终保留', () => {
    const blocked = loadHints({
        showHintAlways: false,
        currentMode: 'find',
        currentLevelId: 'zh-chars-lv3',
        currentTopic: { id: 'zh-chars', manifestLevel: 3 },
    }, new Set(['hint-hidden']));
    blocked.hints.showHint();
    assert.equal(blocked.classes.has('hint-hidden'), true);

    const math = loadHints({
        showHintAlways: false,
        currentMode: 'math',
        currentLevelId: 'zh-math-lv1',
        currentTopic: { id: 'zh-math' },
    }, new Set(['hint-hidden']));
    math.hints.showHint();
    assert.equal(math.classes.has('hint-hidden'), false);
    math.hints.hideHint();
    assert.equal(math.classes.has('hint-hidden'), false);
});

test('记忆翻翻玩法已下线：注册、设置项与状态枚举均不再提供 memory', () => {
    const modes = fs.readFileSync(path.join(ROOT, 'js', 'modes.js'), 'utf8');
    assert.doesNotMatch(modes, /MODES\.memory\s*=/);
    assert.doesNotMatch(modes, /id:\s*'memory'/);
    const schema = fs.readFileSync(path.join(ROOT, 'js', 'settings-schema.js'), 'utf8');
    assert.doesNotMatch(schema, /value:\s*'memory'/);
    const state = fs.readFileSync(path.join(ROOT, 'js', 'state.js'), 'utf8');
    assert.doesNotMatch(state, /'memory'/);
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.doesNotMatch(css, /memory-card|memoryReveal/);
});
