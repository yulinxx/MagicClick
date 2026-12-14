import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameActions, bindGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

function loadPeek() {
    const calls = { correct: 0, wrong: 0, noteWrong: 0, pick: 0, lock: 0, replay: 0, fail: 0, success: 0 };
    const state = { gameActive: true, paused: false, streak: 2, correctOnce: 0, targetTotal: 20, currentSkin: 'line-art' };
    const App = { mods: {} };
    const actions = createGameActions();
    const game = {
        noteWrongClick: () => { calls.noteWrong++; },
        pickNewTarget: () => { calls.pick++; },
        lockCurrentTarget: () => { calls.lock++; },
        replayTarget: () => { calls.replay++; },
        runWhenActive: (fn) => fn()
    };
    bindGameActions(actions, game);
    App.register = (name, factory) => { const exp = {}; factory(exp, App); App.mods[name] = exp; };
    App.get = (name) => {
        if (name === 'state') return { get: (k) => state[k], set: (k, v) => { state[k] = v; } };
        if (name === 'utils') return { shuffle: (arr) => arr };
        if (name === 'utilsGame') return { awardCorrect: () => { calls.correct++; state.correctOnce++; }, awardWrong: () => { calls.wrong++; } };
        if (name === 'effects') return { showFail: () => { calls.fail++; }, celebrateHit: () => {} };
        if (name === 'audio') return { playSound: (n) => { if (n === 'success') calls.success++; } };
        if (name === 'gameActions') return actions;
        if (name === 'modes') return { registerMount() {} };
        return App.mods[name];
    };
    // minimal DOM stubs
    global.document = {
        createElement: (tag) => makeNode(tag),
        createElementNS: (_ns, tag) => makeNode(tag)
    };
    global.HTMLElement = Object;
    function makeNode(tag) {
        const node = {
            tagName: tag.toUpperCase(),
            children: [],
            className: '',
            dataset: {},
            style: {},
            attrs: {},
            textContent: '',
            classList: {
                _s: new Set(),
                add(...xs) { xs.forEach(x => this._s.add(x)); node.className = [...this._s].join(' '); },
                remove(...xs) { xs.forEach(x => this._s.delete(x)); node.className = [...this._s].join(' '); },
                contains(x) { return this._s.has(x); }
            },
            appendChild(c) { this.children.push(c); c.parentNode = node; return c; },
            setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') { node.className = String(v); node.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); } if (k.startsWith('data-')) node.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); },
            getAttribute(k) { return this.attrs[k]; },
            querySelector(sel) { return find(node, sel); },
            querySelectorAll(sel) { return findAll(node, sel); },
            addEventListener(type, fn) { (node._ev = node._ev || {})[type] = fn; },
            click() { node._ev?.click?.({ stopPropagation() {} }); }
        };
        return node;
    }
    function matchSel(n, sel) {
        if (sel.startsWith('.')) return (n.className || '').split(/\s+/).includes(sel.slice(1));
        return n.tagName?.toLowerCase() === sel.toLowerCase();
    }
    function find(n, sel) { for (const c of n.children || []) { if (matchSel(c, sel)) return c; const r = find(c, sel); if (r) return r; } return null; }
    function findAll(n, sel, out = []) { for (const c of n.children || []) { if (matchSel(c, sel)) out.push(c); findAll(c, sel, out); } return out; }

    new Function('App', read('js/peek-shapes.js'))(App);
    new Function('App', read('js/peek.js'))(App);
    return { peek: App.mods.peek, calls, state, App };
}

test('peek 模块：导出 renderInto，渲染无框文字与整页散落图形', () => {
    const { peek } = loadPeek();
    assert.equal(typeof peek.renderInto, 'function');
    const layer = global.document.createElement('div');
    const topic = { id: 'zh-chars', items: [{ text: '口' }, { text: '日' }, { text: '目' }, { text: '田' }, { text: '中' }] };
    peek.renderInto(layer, topic.items[0], topic);
    const board = layer.children.find(c => (c.className || '').includes('peek-board'));
    assert.ok(board, '应有 peek-board');
    const words = board.children.filter(c => (c.className || '').includes('peek-word'));
    const shapes = board.children.filter(c => (c.className || '').includes('peek-shape'));
    assert.ok(words.length >= 4, '应有多个候选字');
    assert.ok(words.some(c => c.dataset.target === '1'), '应包含目标字');
    assert.ok(shapes.length >= 6, '应有整页散落几何图形');
    assert.ok(shapes.some(c => (c.className || '').includes('is-occluder')), '应有压在文字上的遮挡图形');
    // 无大框卡片
    assert.equal(board.children.filter(c => (c.className || '').includes('peek-card')).length, 0);
    for (const w of words) {
        const text = w.children.find(c => (c.className || '').includes('peek-text'));
        assert.ok(text && text.textContent, '应显示字');
    }
    delete global.document;
});

test('peek 判定：点错记错不揭开，点对揭开并计分换题', () => {
    const { peek, calls, state } = loadPeek();
    const layer = global.document.createElement('div');
    const topic = { id: 'zh-chars', items: [{ text: '口' }, { text: '日' }, { text: '目' }, { text: '田' }] };
    peek.renderInto(layer, topic.items[0], topic);
    const board = layer.children[0];
    const words = board.children.filter(c => (c.className || '').includes('peek-word'));
    const wrong = words.find(c => c.dataset.target !== '1');
    const right = words.find(c => c.dataset.target === '1');

    wrong.click();
    assert.equal(calls.wrong, 1);
    assert.equal(calls.noteWrong, 1);
    assert.equal(calls.correct, 0);
    assert.equal(state.correctOnce, 0);
    assert.ok(wrong.classList.contains('is-wrong'));
    assert.ok(!wrong.classList.contains('is-revealed'));

    right.click();
    assert.equal(calls.correct, 1);
    assert.equal(calls.pick, 1);
    assert.ok(right.classList.contains('is-revealed'));
    delete global.document;
});

test('peek 在非 line-art 皮肤下不渲染几何图形（仅本皮肤显示）', () => {
    const { peek } = loadPeek();
    // 覆盖 skin 为其它皮肤
    const layer = global.document.createElement('div');
    const topic = { id: 'zh-chars', items: [{ text: '口' }, { text: '日' }, { text: '目' }, { text: '田' }, { text: '中' }] };
    // loadPeek 内部 state.currentSkin 默认 line-art；这里临时改掉
    // 通过重新加载一个 state 为 candy 的实例
    const App = { mods: {} };
    const state = { gameActive: true, paused: false, streak: 0, correctOnce: 0, targetTotal: 20, currentSkin: 'candy' };
    const actions = createGameActions();
    bindGameActions(actions, {
        noteWrongClick: () => {}, pickNewTarget: () => {}, lockCurrentTarget: () => {},
        replayTarget: () => {}, runWhenActive: fn => fn(), currentLevelNumber: () => 1
    });
    App.register = (name, factory) => { const exp = {}; factory(exp, App); App.mods[name] = exp; };
    App.get = (name) => {
        if (name === 'state') return { get: (k) => state[k], set: (k, v) => { state[k] = v; } };
        if (name === 'utils') return { shuffle: (arr) => arr };
        if (name === 'utilsGame') return { awardCorrect: () => {}, awardWrong: () => {} };
        if (name === 'effects') return { showFail: () => {}, celebrateHit: () => {} };
        if (name === 'audio') return { playSound: () => {} };
        if (name === 'gameActions') return actions;
        if (name === 'modes') return { registerMount() {} };
        return App.mods[name];
    };
    function makeNode(tag) {
        const node = { tagName: tag.toUpperCase(), children: [], className: '', dataset: {}, style: {}, attrs: {}, textContent: '',
            classList: { _s: new Set(), add(...xs){xs.forEach(x=>this._s.add(x)); node.className=[...this._s].join(' ');}, remove(...xs){xs.forEach(x=>this._s.delete(x)); node.className=[...this._s].join(' ');}, contains(x){return this._s.has(x);} },
            appendChild(c){ this.children.push(c); c.parentNode=node; return c; },
            setAttribute(k,v){ this.attrs[k]=String(v); if(k==='class'){ node.className=String(v); node.classList._s=new Set(String(v).split(/\s+/).filter(Boolean)); } if(k.startsWith('data-')) node.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=String(v); },
            getAttribute(k){ return this.attrs[k]; },
            querySelector(sel){ return find(node,sel); }, querySelectorAll(sel){ return findAll(node,sel); },
            addEventListener(type,fn){ (node._ev=node._ev||{})[type]=fn; }, click(){ node._ev?.click?.({stopPropagation(){}}); } };
        return node;
    }
    function matchSel(n, sel) { if (sel.startsWith('.')) return (n.className || '').split(/\s+/).includes(sel.slice(1)); return n.tagName?.toLowerCase()===sel.toLowerCase(); }
    function find(n, sel) { for (const c of n.children||[]) { if (matchSel(c,sel)) return c; const r=find(c,sel); if(r) return r; } return null; }
    function findAll(n, sel, out=[]) { for (const c of n.children||[]) { if (matchSel(c,sel)) out.push(c); findAll(c,sel,out); } return out; }
    global.document = { createElement: makeNode, createElementNS: (_ns, tag) => makeNode(tag) };
    new Function('App', read('js/peek-shapes.js'))(App);
    new Function('App', read('js/peek.js'))(App);
    const peek2 = App.mods.peek;
    const layer2 = global.document.createElement('div');
    peek2.renderInto(layer2, topic.items[0], topic);
    const board = layer2.children[0];
    const words = board.children.filter(c => (c.className || '').includes('peek-word'));
    const shapes = board.children.filter(c => (c.className || '').includes('peek-shape'));
    assert.ok(words.length >= 4, '非 line-art 皮肤也应显示候选字');
    assert.equal(shapes.length, 0, '非 line-art 皮肤不应渲染几何图形');
    delete global.document;
});

test('peek 接线：variant/模式/运行器/静态分支/状态枚举已替换 connect', () => {
    const modes = read('js/modes.js');
    const layout = read('js/static-layout.js');
    const game = read('js/game.js');
    const state = read('js/state.js');
    const main = read('src/main.ts');
    const resolve = read('src/domain/gameplay/resolve.ts');
    const variants = read('src/domain/gameplay/variants.ts');
    assert.ok(variants.includes("id: 'peek'") && variants.includes("name: '遮遮看'"));
    assert.ok(modes.includes('MODES.peek = {') && modes.includes("runner: 'static'"));
    assert.ok(modes.includes('const declared = typeof selected.runner'));
    assert.ok(!modes.includes("MODES.connect"));
    // static-layout 通过通用 mode.mount 分发，不直连 peek
    assert.ok(layout.includes('modeDef.mount'));
    assert.ok(!layout.includes("App.get('peek')"));
    assert.ok(!layout.includes("App.get('connect')"));
    assert.ok(modes.includes("presentation: { hint: '🫣 遮遮看"));
    const playVariantSchema = state.match(/playVariant:\s*\{[^}]*\}/)?.[0] || '';
    assert.ok(playVariantSchema && !playVariantSchema.includes('enum:'), '偏好不再用固定 ID 枚举阻挡扩展');
    assert.ok(!state.includes("'connect'"));
    assert.ok(main.includes("import '../js/peek-shapes.js';"));
    assert.ok(main.includes("import '../js/peek.js';"));
    const app = read('js/app.ts');
    const loadOrder = app.match(/const LOAD_ORDER = \[([\s\S]*?)\];/)?.[1] || '';
    assert.ok(loadOrder.includes("'peek'"), 'peek 必须在首次 mode.mount 前随加载队列实例化并注册 mount');
    assert.ok(loadOrder.indexOf("'staticModes'") < loadOrder.indexOf("'peek'"), 'peek 注册应晚于 modes 工厂所在批次');
    assert.ok(!main.includes("connect.js"));
    assert.ok(!main.includes("line-figures.js"));
    assert.ok(variants.includes("id: 'peek'"), 'peek 只在变体元信息中声明，不在解析器里写 ID 分支');
    assert.ok(!resolve.includes("'peek'"));
    assert.ok(!resolve.includes("'connect'"));
    // 核心不应直连 peek/line-art（由模式 mount / 皮肤能力 hook 承载）
    const spawn = read('js/spawn.js');
    const gameJs = read('js/game.js');
    assert.ok(!gameJs.includes("App.get('peek')"));
    assert.ok(!spawn.includes('attachLineArtLabelShape'));
    assert.ok(spawn.includes('flyingLabel?.decorate'));
    assert.ok(gameJs.includes('pageDecor?.sync'));
});

test('几何背景：装饰层可见，随机中心按图形尺寸留边，样式版本刷新', () => {
    const { App } = loadPeek();
    const randomCenter = App.mods.peekShapes.randomCenterPercent;
    for (let i = 0; i < 100; i++) {
        const x = randomCenter(1000, 120, 8);
        const y = randomCenter(700, 120, 12);
        assert.ok(x >= 8.72 && x <= 91.28, `横向中心越界: ${x}`);
        assert.ok(y >= 12.457 && y <= 87.543, `纵向中心越界: ${y}`);
    }
    assert.equal(randomCenter(100, 500, 10), 50, '舞台过小时应居中而非生成反向区间');
    delete global.document;

    const css = read('style-skins.css');
    assert.ok(css.includes('#game-screen.skin-line-art .ambient-decor .ambient-emoji'));
    assert.ok(!css.includes('#game-screen.skin-line-art .ambient-decor { display: none !important; }'));
    assert.ok(/\.peek-shape \{\s*position: absolute;/s.test(css));
    const html = read('index.html');
    assert.ok(!html.includes('style-skins.css?v=20261209-scenes'), '新增几何样式后必须刷新缓存版本');
});

test('peek 样式与皮肤：线条几何皮肤保留，整页散落无遮框，无 connect 残留', () => {
    const css = read('style-skins.css');
    const skin = read('js/skins/line-art.js');
    assert.ok(skin.includes("id: 'line-art'"));
    assert.ok(css.includes('#game-screen.skin-line-art'));
    assert.ok(css.includes('.peek-board'));
    assert.ok(css.includes('.peek-word'));
    assert.ok(css.includes('.peek-shape'));
    assert.ok(css.includes('.peek-shape.is-occluder'));
    assert.ok(!css.includes('.peek-card'));
    assert.ok(!css.includes('connect-board'));
    assert.ok(!css.includes('connect-mode'));
});
