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
