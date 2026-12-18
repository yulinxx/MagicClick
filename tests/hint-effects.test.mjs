import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function classList(_el) {
    const set = new Set();
    return {
        add(...names) { names.forEach(n => set.add(n)); },
        remove(...names) { names.forEach(n => set.delete(n)); },
        contains(name) { return set.has(name); },
        toString() { return [...set].join(' '); }
    };
}

function fakeEl() { return { classList: classList(), style: {}, querySelector() { return null; } }; }

function loadHints(options = {}) {
    const td = fakeEl();
    const source = fakeEl();
    const slots = fakeEl();
    const panel = {
        ...fakeEl(),
        querySelector(sel) {
            if (sel === '.phrase-source-hint') return source;
            if (sel === '.phrase-slots') return slots;
            return null;
        }
    };
    const screen = fakeEl();
    const nodes = { 'target-display': td, 'phrase-slot-panel': panel, 'game-screen': screen };
    const values = {
        currentMode: 'build',
        currentLevelId: 'zh-words-lv1',
        currentTopic: { id: 'zh-words' },
        showHintAlways: false,
        hintEffect: 'hide-text',
        hintEffectDelayMs: 1500,
        hintEffectByLevel: '{}',
        ...(options.values || {})
    };
    const saved = [];
    const actions = createGameActions();
    const state = {
        get(key) { return values[key]; },
        set(key, value) { values[key] = value; },
        savePref(key, value) { saved.push([key, value]); values[key] = value; }
    };
    let registered;
    const App = {
        register(name, factory) { if (name === 'hints') registered = factory; },
        get(name) {
            if (name === 'gameActions') return actions;
            if (name === 'utils') return { $(id) { return nodes[id] || null; } };
            if (name === 'config') return { LEVELS: options.levels || [] };
            if (name === 'state') return state;
            if (name === 'modes') return {
                // 最小运行环境按当前模式提供与 modes.js 相同的提示能力。
                getCapability(namespace) {
                    const id = values.currentMode;
                    if (namespace === 'presentation') return {
                        hintRoot: id === 'build' ? 'phrase-source' : undefined,
                        persistentHint: id === 'math' || id === 'pair-word'
                    };
                    if (namespace === 'layout') return {
                        hintRelayout: id === 'build' ? 'build' : undefined
                    };
                    return {};
                }
            };
            return null;
        }
    };
    const timers = [];
    let nextTimerId = 1;
    const sandbox = {
        App, Math, JSON, Number, String, Array, Object, isFinite, console,
        document: { addEventListener() {}, removeEventListener() {} },
        window: {},
        requestAnimationFrame() {},
        setTimeout(fn, ms) { const id = nextTimerId++; timers.push({ id, fn, ms }); return id; },
        clearTimeout(id) { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); }
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'hints.js'), 'utf8'), sandbox);
    const api = {};
    registered(api, App);
    return { api, td, source, slots, panel, screen, values, saved, timers };
}

test('提示淡化：默认不淡化（儿童模式）；只改提示文字，不删除提示 / 重听 / 答题槽位', () => {
    const { api, td, source, slots, panel, timers } = loadHints();
    assert.equal(api.HINT_EFFECT_DELAY_MS, 1500);
    assert.equal(api.HINT_EFFECT_DEFAULT, 'off', '10 岁以下儿童默认题面常显');
    assert.deepEqual([...api.HINT_EFFECT_MODES], ['off', 'hide-text', 'translucent']);

    api.showHint();
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 1500);
    assert.equal(source.classList.contains('hint-hidden'), false);
    timers[0].fn();
    assert.equal(source.classList.contains('hint-hidden'), true);
    assert.equal(source.classList.contains('hint-translucent'), false);
    assert.equal(slots.classList.contains('hint-hidden'), false);
    assert.equal(slots.classList.contains('hint-translucent'), false);
    assert.equal(td.classList.contains('hint-hidden'), false, 'build 的 `.target-display` 本来就让位，不加隐藏');
    assert.ok(panel, '提示框保留');
    assert.ok(panel.querySelector('.phrase-source-hint'), '原词提示保留');
});

test('提示淡化：translucent / off / 重新出现 / hideHint', () => {
    const translucent = loadHints({ values: { hintEffect: 'translucent' } });
    translucent.api.showHint();
    translucent.timers[0].fn();
    assert.equal(translucent.source.classList.contains('hint-translucent'), true);
    assert.equal(translucent.source.classList.contains('hint-hidden'), false);
    assert.equal(translucent.slots.classList.contains('hint-translucent'), false);
    translucent.api.showHint();
    assert.equal(translucent.source.classList.contains('hint-translucent'), false, '重新出现先清掉旧状态');
    translucent.api.hideHint();
    assert.equal(translucent.source.classList.contains('hint-hidden'), true, 'hideHint 只隐藏文字状态，不删除框');

    const off = loadHints({ values: { hintEffect: 'off' } });
    off.api.showHint();
    assert.equal(off.timers.length, 0, 'off 不安排自动淡化');
    assert.equal(off.source.classList.contains('hint-hidden'), false);
});

test('提示淡化：每级 inherit / off / hide-text / translucent；每级覆盖优先', () => {
    const perLevel = loadHints({
        values: { hintEffect: 'off', hintEffectByLevel: JSON.stringify({ 'zh-words-lv1': 'translucent' }) }
    });
    perLevel.api.showHint();
    assert.equal(perLevel.timers.length, 1, '每级覆盖盖过全局 off');
    perLevel.timers[0].fn();
    assert.equal(perLevel.source.classList.contains('hint-translucent'), true);
    assert.equal(perLevel.api.getHintEffectOverride('zh-words-lv1'), 'translucent');
    assert.equal(perLevel.api.hintEffectForCurrentLevel(), 'translucent');

    perLevel.api.setHintEffectOverride('zh-words-lv1', null);
    assert.equal(perLevel.api.getHintEffectOverride('zh-words-lv1'), 'inherit');
    assert.equal(perLevel.api.hintEffectForCurrentLevel(), 'off', 'inherit 回退全局');
    perLevel.api.setHintEffectOverride('zh-words-lv1', 'hide-text');
    assert.equal(perLevel.api.hintEffectForCurrentLevel(), 'hide-text');
    perLevel.api.setHintEffectOverride('zh-words-lv1', 'off');
    assert.equal(perLevel.api.hintEffectForCurrentLevel(), 'off');
});

test('提示淡化：级别配置可提供默认值；showHintAlways 常驻；数学 / 拼词语不受影响', () => {
    const levelConfig = loadHints({
        values: { hintEffect: 'off' },
        levels: [{ levelId: 'zh-words-lv1', hintEffect: 'translucent' }]
    });
    assert.equal(levelConfig.api.hintEffectForCurrentLevel(), 'translucent');
    levelConfig.values.hintEffectByLevel = JSON.stringify({ 'zh-words-lv1': 'off' });
    assert.equal(levelConfig.api.hintEffectForCurrentLevel(), 'off', '每级用户覆盖盖过级别配置');

    const persistent = loadHints({ values: { showHintAlways: true, hintEffect: 'translucent' } });
    persistent.api.showHint();
    assert.equal(persistent.timers.length, 0);
    assert.equal(persistent.source.classList.contains('hint-translucent'), false);

    const math = loadHints({ values: { currentMode: 'math', hintEffect: 'translucent' } });
    math.values.currentMode = 'math';
    math.api.showHint();
    assert.equal(math.timers.length, 0);
    assert.equal(math.td.classList.contains('hint-translucent'), false);
    assert.equal(math.td.classList.contains('hint-hidden'), false);

    const pair = loadHints({ values: { currentMode: 'pair-word', hintEffect: 'translucent' } });
    pair.values.currentMode = 'pair-word';
    pair.api.showHint();
    assert.equal(pair.timers.length, 0);
    assert.equal(pair.td.classList.contains('hint-translucent'), false);
});

test('答对反馈展开题面：取消待执行的自动淡化，但不覆盖手动隐藏', () => {
    const automatic = loadHints({ values: { currentMode: 'find', hintEffect: 'hide-text' } });
    automatic.api.showHint();
    assert.equal(automatic.timers.length, 1);
    automatic.td.classList.add('hint-hidden');
    automatic.api.revealForFeedback();
    assert.equal(automatic.timers.length, 0, '报词期间不再安排自动淡化');
    assert.equal(automatic.td.classList.contains('hint-hidden'), false);

    const manual = loadHints({ values: { currentMode: 'find', hintEffect: 'hide-text' } });
    manual.api.showHint();
    manual.api.toggleHint();
    assert.equal(manual.td.classList.contains('hint-hidden'), true);
    manual.api.revealForFeedback();
    assert.equal(manual.td.classList.contains('hint-hidden'), true, '孩子主动隐藏的题面不被组词反馈强行展开');
});

test('拼一拼重复提示清理：保留 `.phrase-slot-panel`，移除第二套 `.target-display`，所有提示保留重听', () => {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'utils-game.js'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.ok(source.includes("source.className = 'phrase-source-hint'"), 'render `.phrase-source-hint`');
    assert.ok(source.includes("sourceText.className = 'phrase-source-text'"));
    assert.ok(source.includes("sourcePinyin.className = 'phrase-source-pinyin'"));
    assert.ok(source.includes("slotsWrap.className = 'phrase-slots'"));
    assert.ok(source.includes("replay.className = 'build-replay-btn'"), '重听按钮不再 conditional on showHintAlways');
    assert.ok(!source.includes("if (!state.get('showHintAlways')) {\n                const replay"), '重听不会因常显而重复 / 缺失');
    assert.ok(!source.includes("className = 'phrase-counter'"), '不恢复已移除的 0/1 计数');

    assert.match(css, /#game-screen\.phrase-mode\.order-hint-visible \.target-display\s*\{[^}]*display:\s*none/);
    assert.ok(!/#game-screen\.phrase-mode\.order-hint-visible \.target-display\s*\{[^}]*display:\s*block/.test(css));
    assert.match(css, /\.phrase-source-text\s*\{[^}]*font-size:\s*var\(--hint-text-size/);
    assert.match(css, /\.phrase-slot\s*\{[^}]*font-size:\s*var\(--hint-text-size/);
    assert.match(css, /\.phrase-source-hint\.hint-hidden[\s\S]*?\.phrase-source-text/);
    assert.match(css, /\.phrase-source-hint\.hint-translucent[\s\S]*?\.phrase-source-text/);
    assert.ok(!/\.phrase-source-hint\.hint-(?:hidden|translucent)[\s\S]{0,200}\.phrase-slot\s*[,{]/.test(css));
});
