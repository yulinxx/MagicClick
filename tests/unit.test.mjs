import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf-8'));

test('manifest: 每个 topic 有 canonical id', () => {
    for (const [lang, o] of Object.entries(manifest.languages)) {
        for (const [key, topic] of Object.entries(o.topics)) {
            assert.equal(topic.id, `${lang}-${key}`);
        }
    }
});

test('manifest: pinyin + alphabet 有真实 levels', () => {
    assert.ok(manifest.languages.zh.topics.pinyin.levels.length >= 1);
    assert.ok(manifest.languages.en.topics.alphabet.levels.length >= 1);
});

test('manifest: count/totalItems 与文件一致', () => {
    for (const [lang, o] of Object.entries(manifest.languages)) {
        for (const [, topic] of Object.entries(o.topics)) {
            let sum = 0;
            for (const lv of topic.levels) {
                const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
                assert.equal(d.items.length, lv.count);
                sum += d.items.length;
            }
            assert.equal(sum, topic.totalItems);
        }
    }
});

test('数据质量: 拼音无 "*", 不重复填充', () => {
    for (const [lang, o] of Object.entries(manifest.languages)) {
        for (const [key, topic] of Object.entries(o.topics)) {
            for (const lv of topic.levels) {
                const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
                const seen = new Set();
                for (const it of d.items) {
                    if (it.pinyin) assert.ok(!String(it.pinyin).includes('*'), `${lv.file} ${it.text}`);
                    const k = it.text || `${it.left}|${it.right}` || it.title;
                    if (!key.includes('poems')) assert.ok(!seen.has(k), `重复 ${lv.file} ${k}`);
                    seen.add(k);
                }
            }
        }
    }
});

test('拼音分级：各级内容不重复，且覆盖声母/韵母/整体认读', () => {
    const levels = manifest.languages.zh.topics.pinyin.levels.map(lv => {
        const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
        return new Set(d.items.map(it => it.text));
    });
    // 相邻等级不应是同一批卡片的复制
    for (let i = 1; i < levels.length; i++) {
        const prev = [...levels[i - 1]];
        const overlap = prev.filter(x => levels[i].has(x)).length;
        assert.ok(overlap < prev.length / 2, `L${i} 与 L${i + 1} 重复过多（${overlap}/${prev.length}）`);
    }
    assert.ok(levels[0].has('b') && levels[0].has('a'), 'L1 含声母与单韵母');
    assert.ok(levels[1].has('ai') && levels[1].has('an'), 'L2 含复韵母与前鼻韵母');
    assert.ok(levels[2].has('ang') && levels[2].has('zhi'), 'L3 含后鼻韵母与整体认读音节');
    // 每张拼音卡都要有可朗读的例字，否则低龄儿童听不到对应发音
    for (const lv of manifest.languages.zh.topics.pinyin.levels) {
        const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
        for (const it of d.items) assert.ok(it.word, `${lv.file} ${it.text} 缺少例字 word`);
    }
});

test('词汇量已扩大', () => {
    assert.ok(manifest.languages.zh.topics.chars.totalItems >= 3000, 'chars >=3000');
    assert.ok(manifest.languages.zh.topics.words.totalItems >= 1000, 'words >=1000');
    assert.ok(manifest.languages.zh.topics.idioms.totalItems >= 400, 'idioms >=400');
});

test('繁体映射 js/trad-map.js 存在且正确', () => {
    const p = path.join(ROOT, 'js', 'trad-map.js');
    assert.ok(fs.existsSync(p));
    const sandbox = {};
    new Function('window', fs.readFileSync(p, 'utf-8'))(sandbox);
    assert.equal(sandbox.TRAD_FULL['爱'], '愛');
    assert.equal(sandbox.TRAD_FULL['学'], '學');
    assert.equal(sandbox.TRAD_FULL['车'], '車');
    assert.equal(sandbox.TRAD_FULL['国'], '國');
});

// ===== progress 逻辑（浏览器 IIFE，用 shim 加载） =====
function loadProgress() {
    const store = {};
    const listeners = {};
    const reg = {};
    global.window = global;
    global.App = {
        register(n, f) { reg[n] = f; },
        get(n) { return reg['__inst_' + n]; }
    };
    const events = { emit() {}, on() {}, off() {} };
    const utils = {
        storageGet: (k, d) => (k in store ? store[k] : d),
        storageSet: (k, v) => { store[k] = v; return true; }
    };
    const config = { STAR_RULES: [{ stars: 3, minPercent: 90 }, { stars: 2, minPercent: 70 }, { stars: 1, minPercent: 50 }] };
    const stateData = {};
    const state = { get: (k) => stateData[k], set: (k, v) => { stateData[k] = v; } };
    const App = {
        register(n, f) { reg[n] = f; },
        get(n) {
            if (n === 'utils') return utils;
            if (n === 'state') return state;
            if (n === 'events') return events;
            if (n === 'config') return config;
            return reg['__inst_' + n];
        }
    };
    global.App = App;
    const src = fs.readFileSync(path.join(ROOT, 'js', 'progress.js'), 'utf-8');
    new Function('App', 'window', src)(App, global.window);
    const exportsObj = {};
    reg['progress'](exportsObj, App);
    return { exportsObj, stateData };
}

test('progress: 星级走 config.STAR_RULES', () => {
    const { exportsObj } = loadProgress();
    assert.equal(exportsObj.starsForPercent(95), 3);
    assert.equal(exportsObj.starsForPercent(75), 2);
    assert.equal(exportsObj.starsForPercent(55), 1);
    assert.equal(exportsObj.starsForPercent(30), 0);
});

test('progress: 数学错题去重，复习答对后移出队列', () => {
    const { exportsObj, stateData } = loadProgress();
    stateData.mathReview = [];
    const q = { key: 'add:1+2', id: 'q1', prompt: '1 + 2 = ?', answer: '3', skill: 'add', level: 1, choices: [] };
    exportsObj.addMathReview(q, '计算错', 1000);
    assert.equal(stateData.mathReview.length, 1);
    assert.equal(stateData.mathReview[0].question, q, '保存原题快照');
    exportsObj.addMathReview(q, '计算错', 1000);
    assert.equal(stateData.mathReview.length, 1, '同 key 不重复入队');
    assert.equal(stateData.mathReview[0].wrongCount, 2);
    exportsObj.resolveMathReview('add:1+2', true);
    assert.equal(stateData.mathReview.length, 0, '复习答对后移除');
});

test('progress: 每日挑战按日期保存题目与最好成绩', () => {
    const { exportsObj, stateData } = loadProgress();
    stateData.mathDaily = {};
    const qs = [{ text: '1 + 1 = ?', answer: '2', choices: [] }];
    exportsObj.saveMathDaily('2026-12-02', qs);
    assert.equal(exportsObj.getMathDaily('2026-12-02').questions.length, 1);
    const r1 = exportsObj.recordMathDailyResult('2026-12-02', { percent: 80 });
    assert.equal(r1.bestPercent, 80);
    assert.equal(r1.bestStars, 2);
    assert.equal(r1.completed, true);
    const r2 = exportsObj.recordMathDailyResult('2026-12-02', { percent: 60 });
    assert.equal(r2.bestPercent, 80, '保留历史最好成绩');
    assert.equal(r2.lastPercent, 60);
});

test('progress: 通关后失败不会清除 cleared', () => {
    const { exportsObj, stateData } = loadProgress();
    stateData.levelStars = {}; stateData.levelBest = {}; stateData.levelCleared = {}; stateData.easyWords = [];
    exportsObj.recordResult('zh-chars-lv1', { percent: 100, pass: true });
    assert.equal(stateData.levelCleared['zh-chars-lv1'], true);
    exportsObj.recordResult('zh-chars-lv1', { percent: 10, pass: false });
    assert.equal(stateData.levelCleared['zh-chars-lv1'], true, '一旦通关永久保留');
});

// ===== 泡泡载体图标回退 =====
function loadVisuals() {
    const reg = {};
    const win = {};
    const App = {
        register(n, f) { reg[n] = f; },
        get() { return {}; }
    };
    const src = fs.readFileSync(path.join(ROOT, 'js', 'visuals.js'), 'utf-8');
    new Function('App', 'window', src)(App, win);
    const exportsObj = {};
    reg.visuals(exportsObj, App);
    return exportsObj;
}

test('泡泡载体：词条没有 emoji 时回退默认图标', () => {
    const visuals = loadVisuals();
    const skinPool = ['🚀', '🛸'];
    assert.equal(visuals.resolveCarrierEmoji({ text: '山', emoji: '⛰️' }, skinPool), '⛰️');
    for (let i = 0; i < 12; i++) {
        const empty = visuals.resolveCarrierEmoji({ text: '山', emoji: '' }, skinPool);
        assert.ok(skinPool.includes(empty), '空 emoji 应回退皮肤图标池');
        const missing = visuals.resolveCarrierEmoji({ text: '山' }, skinPool);
        assert.ok(skinPool.includes(missing), '缺失 emoji 应回退皮肤图标池');
    }
    assert.ok(visuals.resolveCarrierEmoji({ text: '山', emoji: '' }), '没有皮肤池时使用通用默认图标');
    assert.equal(visuals.resolveCarrierEmoji(null, skinPool), '');
});
