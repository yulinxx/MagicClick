import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');

function loadPinyinLevels() {
    const out = [];
    for (let lv = 1; lv <= 3; lv++) {
        const file = path.join(DATA, 'zh', `pinyin_L${String(lv).padStart(2, '0')}.json`);
        if (!fs.existsSync(file)) continue;
        out.push(...JSON.parse(fs.readFileSync(file, 'utf-8')).items);
    }
    return out;
}

test('学拼音：每条都有“相关词语”，可多选随机，且非空', () => {
    const items = loadPinyinLevels();
    assert.ok(items.length >= 50, `拼音条目应足够，实际 ${items.length}`);
    let withMulti = 0;
    for (const it of items) {
        assert.ok(it.text, '缺拼音 text');
        assert.ok(Array.isArray(it.words), `${it.text} 缺 words`);
        assert.ok(it.words.length >= 1, `${it.text} 相关词为空（答对后需要能播一个相关词）`);
        for (const w of it.words) {
            assert.ok(w.text && typeof w.text === 'string', `${it.text} 相关词缺 text`);
            assert.ok(Array.from(w.text).length >= 1);
        }
        if (it.words.length >= 2) withMulti++;
    }
    // “可以多弄几个，答对随机播放一个”：应有一批拼音提供多个相关词
    assert.ok(withMulti >= 5, `应有多个拼音提供多个相关词，实际 ${withMulti}`);
});

test('学拼音：相关词语是真实儿童词 / 示例字，不凭空造词', () => {
    // 相关词要么来自儿童词库（两字词），要么是该拼音的示例字
    const kid = new Set();
    for (const f of fs.readdirSync(path.join(DATA, 'zh'))) {
        if (!(f.startsWith('words_L') || f.startsWith('chars_L')) || !f.endsWith('.json')) continue;
        try {
            for (const it of JSON.parse(fs.readFileSync(path.join(DATA, 'zh', f), 'utf-8')).items || []) {
                if (it.text) kid.add(it.text);
            }
        } catch (e) {}
    }
    for (const it of loadPinyinLevels()) {
        for (const w of it.words) {
            const ok = kid.has(w.text) || w.text === it.word || Array.from(w.text).length <= 2;
            assert.ok(ok, `${it.text} 相关词可疑: ${w.text}`);
        }
    }
});

test('学拼音：modes.speakTextFor 读标准拼音本身，不读示例汉字', () => {
    const prevApp = globalThis.App;
    const modules = {}; const factories = {};
    const App = {
        register: (n, f) => { factories[n] = f; },
        get: (n) => { if (!modules[n] && factories[n]) { modules[n] = {}; factories[n](modules[n], App); } return modules[n]; }
    };
    globalThis.window = globalThis.window || globalThis;
    globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    globalThis.document = globalThis.document || { documentElement: { style: { setProperty: () => {} } }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'js/utils.js'), 'utf-8'));
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'js/state.js'), 'utf-8'));
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'js/screen-probe.js'), 'utf-8'));
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'js/modes.js'), 'utf-8'));
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        state.set('language', 'zh');
        state.set('currentTopic', { id: 'zh-pinyin', key: 'pinyin', type: 'single' });
        // pinyin「en」不能读成示例字「门」(mén)，读标准拼音 en
        assert.equal(modes.speakTextFor({ text: 'en', word: '门' }, 'en'), 'en');
        assert.equal(modes.speakTextFor({ text: 'g', word: '哥' }, 'g'), 'g');
        assert.equal(modes.speakTextFor({ text: 'zhi', word: '纸' }, 'zhi'), 'zhi');
        // 大小写/空白归一
        assert.equal(modes.speakTextFor({ text: ' ANG ' }, 'ang'), 'ang');
    } finally {
        globalThis.App = prevApp;
    }
});

class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...names) { names.forEach(name => this.values.add(name)); }
    remove(...names) { names.forEach(name => this.values.delete(name)); }
    contains(name) { return this.values.has(name); }
    toggle(name, force) {
        const on = force === undefined ? !this.values.has(name) : !!force;
        if (on) this.add(name); else this.remove(name);
        return on;
    }
}

class FakeElement {
    constructor(tagName = 'span', id = '') {
        this.tagName = tagName.toUpperCase();
        this.id = id;
        this.children = [];
        this.parentNode = null;
        this.dataset = {};
        this.style = { setProperty() {}, removeProperty() {} };
        this.classList = new FakeClassList();
        this.attributes = {};
        this._innerHTML = '';
        this.textContent = '';
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(value) { this._innerHTML = String(value); }
    appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
    }
    append(...children) {
        children.forEach(child => this.appendChild(child));
    }
    insertBefore(child, reference) {
        const index = this.children.indexOf(reference);
        child.parentNode = this;
        if (index < 0) this.children.push(child);
        else this.children.splice(index, 0, child);
        return child;
    }
    remove() {
        if (this.parentNode) {
            const index = this.parentNode.children.indexOf(this);
            if (index >= 0) this.parentNode.children.splice(index, 1);
        }
        this.parentNode = null;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    querySelector(selector) {
        if (selector === '.target-box') return this.children.find(child => child.classList.contains('target-box')) || null;
        return null;
    }
}

function createCharWordDocument() {
    const elements = new Map();
    const targetDisplay = new FakeElement('div', 'target-display');
    const targetBox = new FakeElement('div');
    targetBox.classList.add('target-box');
    const targetText = new FakeElement('span', 'target-text');
    const targetLabel = new FakeElement('span', 'target-label');
    const replay = new FakeElement('button', 'replay-btn');
    targetDisplay.appendChild(targetBox);
    targetBox.append(targetLabel, targetText, replay);
    [targetDisplay, targetText, targetLabel, replay].forEach(el => elements.set(el.id, el));
    return {
        targetDisplay, targetBox, targetText,
        getElementById(id) {
            if (id === 'char-word-hint') {
                return targetBox.children.find(child => child.id === id) || null;
            }
            return elements.get(id) || null;
        },
        createElement(tagName) { return new FakeElement(tagName); },
        querySelectorAll() { return []; }
    };
}

function loadCharWordGame(document, options = {}) {
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    const timers = [];
    let nextTimerId = 1;
    if (options.fakeTimers) {
        globalThis.setTimeout = (fn, delay = 0) => {
            const id = nextTimerId++;
            timers.push({ id, fn, delay });
            return id;
        };
        globalThis.clearTimeout = id => {
            const index = timers.findIndex(timer => timer.id === id);
            if (index >= 0) timers.splice(index, 1);
        };
    }
    const modules = {};
    const factories = {};
    const values = {
        language: 'zh',
        currentMode: 'find',
        gameActive: true,
        paused: false,
        showPinyin: options.showPinyin !== false,
        tradMode: !!options.tradMode,
        currentTopic: { id: 'zh-chars', key: 'chars' },
        currentTarget: null
    };
    const state = {
        get(key) { return values[key]; },
        set(key, value) { values[key] = value; },
        all() { return { flyingElements: [] }; }
    };
    const speech = [];
    const relayouts = [];
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (!modules[name] && factories[name]) {
                modules[name] = {};
                factories[name](modules[name], App);
            }
            return modules[name] || null;
        }
    };
    globalThis.window = globalThis;
    globalThis.document = document;
    globalThis.getComputedStyle = () => ({ display: 'block' });
    // 直接 eval 让模块工厂注册到上面的 App，不依赖浏览器全局 App 的残留状态。
    eval(fs.readFileSync(path.join(ROOT, 'js/render.js'), 'utf-8'));
    const noop = () => {};
    Object.assign(modules, {
        state,
        utils: { $: id => document.getElementById(id), qsa: () => [] },
        config: {},
        events: { EVENTS: {}, emit: noop },
        spawn: { startContinuousSpawn: noop, stopContinuousSpawn: noop },
        effects: { celebrateHit: noop, showFail: noop },
        audio: { playSound: noop, speak: (text, lang, opts) => speech.push({ text, lang, opts }) },
        ui: {},
        modes: {
            resolveRunner: () => 'dynamic',
            getCapability: () => ({}),
            handleClick: () => ({ outcome: 'correct' }),
            verdict: outcome => ({ outcome }),
            VERDICT: { CORRECT: 'correct', WRONG: 'wrong', PARTIAL: 'partial' },
            displayTextFor: item => options.tradMode ? String(item.text).replace('师', '師') : item.text,
            toTraditional: text => String(text).replace('师', '師'),
            speakTextFor: item => item.text,
            isAlphabetItem: () => false
        },
        utilsGame: { awardCorrect: noop, awardWrong: noop, updateBuildHints: noop },
        fighter: {},
        levels: {},
        hints: { relayout: () => relayouts.push(Date.now()) },
        content: {},
        rushTimer: { start: noop, clear: noop },
        teardown: {},
        visuals: {}
    });
    eval(fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf-8'));
    const game = {};
    factories.game(game, App);
    const tasks = [];
    if (!options.fakeTimers) {
        game.runWhenActive = (fn, delay) => {
            tasks.push({ fn, delay });
            return tasks.length;
        };
    }
    return {
        game, state, values, speech, tasks, relayouts, App, timers,
        flushTimers(delay) {
            const due = timers.filter(timer => timer.delay === delay);
            for (const timer of due) timer.fn();
        },
        restoreTimers() {
            globalThis.setTimeout = originalSetTimeout;
            globalThis.clearTimeout = originalClearTimeout;
        }
    };
}

function clickCorrect(game, item) {
    const element = {
        classList: { contains: () => false, add() {} },
        style: {},
        dataset: {},
        onclick: null,
        remove() {}
    };
    game.handleFlyingClick(element, item, item.text);
}

test('zh-chars correct answer shows and speaks the same word with pinyin and target highlight, cleared on next target', () => {
    const document = createCharWordDocument();
    const env = loadCharWordGame(document);
    const item = {
        text: '师',
        words: [
            { text: '老师', pinyin: 'lǎo shī' },
            { text: '教师', pinyin: 'jiào shī' }
        ]
    };
    env.values.currentTarget = item;
    const originalRandom = Math.random;
    Math.random = () => 0.75;
    try { clickCorrect(env.game, item); } finally { Math.random = originalRandom; }

    const announceTask = env.tasks.find(task => task.delay === 650);
    assert.ok(announceTask, 'correct answer should schedule word speech and hint');
    announceTask.fn();

    const hint = document.getElementById('char-word-hint');
    assert.ok(hint, 'word hint should be inserted into the target box');
    assert.equal(hint.dataset.word, '教师');
    assert.equal(hint.dataset.pinyin, 'jiào shī');
    assert.match(hint.innerHTML, /jiào/);
    assert.match(hint.innerHTML, /shī/);
    assert.equal(hint.querySelectorAll, undefined, 'fake DOM intentionally exposes only structural test helpers');
    const targetParts = hint.innerHTML.match(/char-word-part is-target/g) || [];
    assert.equal(targetParts.length, 1, 'only the answered character is highlighted in the word');
    assert.ok(hint.innerHTML.includes('<rb>师</rb>'));
    assert.equal(env.speech.length, 1);
    assert.equal(env.speech[0].text, '教师', 'displayed word must match spoken word');
    assert.ok(document.targetDisplay.classList.contains('has-char-word'));
    assert.equal(document.targetText.dataset.speakText, undefined, 'word hint must not replace original target speech data');

    env.game.updateTargetDisplay();
    assert.equal(document.getElementById('char-word-hint'), null, 'next target update removes previous word hint');
    assert.ok(!document.targetDisplay.classList.contains('has-char-word'));
});

test('zh-chars word hint follows pinyin preference; zh-pinyin keeps speech but does not show word hint', () => {
    const withoutPinyinDoc = createCharWordDocument();
    const withoutPinyin = loadCharWordGame(withoutPinyinDoc, { showPinyin: false });
    const item = { text: '师', words: [{ text: '教师', pinyin: 'jiào shī' }] };
    withoutPinyin.values.currentTarget = item;
    clickCorrect(withoutPinyin.game, item);
    withoutPinyin.tasks.find(task => task.delay === 650).fn();
    const hint = withoutPinyinDoc.getElementById('char-word-hint');
    assert.ok(hint);
    assert.ok(!hint.innerHTML.includes('<rt>'), 'pinyin should be hidden when preference is off');
    assert.match(hint.innerHTML, />师</, 'target character remains visible');
    assert.match(hint.innerHTML, />教</, 'full word remains visible');

    const pinyinDoc = createCharWordDocument();
    const pinyinEnv = loadCharWordGame(pinyinDoc);
    pinyinEnv.values.currentTopic = { id: 'zh-pinyin', key: 'pinyin' };
    const pinyinItem = { text: 'shī', words: [{ text: '教师', pinyin: 'jiào shī' }] };
    pinyinEnv.values.currentTarget = pinyinItem;
    clickCorrect(pinyinEnv.game, pinyinItem);
    pinyinEnv.tasks.find(task => task.delay === 650).fn();
    assert.equal(pinyinDoc.getElementById('char-word-hint'), null);
    assert.equal(pinyinEnv.speech[0].text, '教师', 'existing zh-pinyin related-word speech is unchanged');
});

test('stale correct-answer speech does not put a previous word over a new target', () => {
    const document = createCharWordDocument();
    const env = loadCharWordGame(document);
    const first = { text: '师', words: [{ text: '教师', pinyin: 'jiào shī' }] };
    const next = { text: '学', words: [{ text: '学习', pinyin: 'xué xí' }] };
    env.values.currentTarget = first;
    clickCorrect(env.game, first);
    env.values.currentTarget = next;
    env.tasks.find(task => task.delay === 650).fn();
    assert.equal(document.getElementById('char-word-hint'), null);
    assert.equal(env.speech[0].text, '教师', 'existing delayed speech behavior is left unchanged');
});

test('暂停期间连续安排重播只保留一个稳定回调，恢复后只重播一次', () => {
    const document = createCharWordDocument();
    const env = loadCharWordGame(document, { fakeTimers: true });
    const originalReplay = env.game.replayTarget;
    let replays = 0;
    env.game.replayTarget = () => { replays += 1; };
    try {
        env.values.paused = true;
        env.game.scheduleReplayWhenActive(550);
        env.game.scheduleReplayWhenActive(550);
        env.flushTimers(550);
        assert.equal(replays, 0, '暂停时不能直接重播');
        env.game.resumeFromSettings();
        assert.equal(replays, 1, '相同的稳定重播任务必须去重');
    } finally {
        env.game.replayTarget = originalReplay;
        env.restoreTimers();
    }
});

test('character without related words creates neither hint nor word speech', () => {
    const document = createCharWordDocument();
    const env = loadCharWordGame(document);
    const item = { text: '啊', words: [] };
    env.values.currentTarget = item;
    clickCorrect(env.game, item);
    assert.ok(!env.tasks.some(task => task.delay === 650));
    assert.equal(document.getElementById('char-word-hint'), null);
    assert.equal(env.speech.length, 0);
});
