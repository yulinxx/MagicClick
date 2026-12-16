import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGameplayCore } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf-8'));

const TOPIC_KEY = 'word-pairs';

function readLevels(lang, key) {
    const topic = manifest.languages[lang].topics[key];
    assert.ok(topic, `${lang}-${key} 未注册`);
    return topic.levels.map(lv => JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8')).items);
}

// ================= 数据层 =================
test('word-pairs: 中英两种语言都有拼词语主题 + 等级选择', () => {
    for (const lang of ['zh', 'en']) {
        const topic = manifest.languages[lang].topics[TOPIC_KEY];
        assert.ok(topic, `${lang}-${TOPIC_KEY} 缺失`);
        assert.equal(topic.id, `${lang}-${TOPIC_KEY}`);
        assert.equal(topic.playType, 'word-pair');
        assert.ok(topic.totalLevels >= 2, `${lang} 至少 2 级，实际 ${topic.totalLevels}`);
        assert.ok(topic.levels.length >= 2);
        assert.equal(topic.totalLevels, topic.levels.length);
        // 级数真实存在且计数一致
        let sum = 0;
        for (const lv of topic.levels) {
            const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
            assert.equal(d.items.length, lv.count);
            sum += d.items.length;
        }
        assert.equal(sum, topic.totalItems);
    }
});

test('word-pairs: 英语 Word Combining 主题名已翻译为拼词语，且生成脚本保持一致', () => {
    const topic = manifest.languages.en.topics[TOPIC_KEY];
    assert.equal(topic.label, '拼词语');
    assert.ok(!JSON.stringify(topic).includes('Word Combining'));

    for (const script of ['gen-word-pairs.cjs', 'grade-levels.cjs']) {
        const src = fs.readFileSync(path.join(ROOT, 'scripts', script), 'utf8');
        assert.ok(!src.includes("'Word Combining'"), `${script} 不能重新写回英文主题名`);
        assert.ok(!src.includes('"Word Combining"'), `${script} 不能重新写回英文主题名`);
    }
});

test('word-pairs: 每条都是可正确组合成词语的部分（两字词 2 部分 / 三字词 3 部分）', () => {
    for (const lang of ['zh', 'en']) {
        for (const items of readLevels(lang, TOPIC_KEY)) {
            assert.ok(items.length > 0);
            for (const it of items) {
                assert.ok(it.text && it.left && it.right, `缺字段: ${JSON.stringify(it)}`);
                assert.notEqual(it.left, it.right, `两半相同无法区分: ${it.text}`);
                if (lang === 'zh') {
                    const len = Array.from(it.text).length;
                    assert.ok(len === 2 || len === 3, `中文应为两字词/三字词: ${it.text}`);
                    // `parts` 拆成 len 个字；合并后还原完整词
                    assert.ok(Array.isArray(it.parts), `缺 parts: ${it.text}`);
                    assert.equal(it.parts.length, len, `parts 数量应=${len}: ${it.text}`);
                    assert.equal(it.parts.map(p => p.text).join(''), it.text, `parts 应拼成完整词: ${it.text}`);
                    assert.equal(new Set(it.parts.map(p => p.text)).size, len, `部分不能重复: ${it.text}`);
                    // left/right 兼容 + 拼音
                    assert.equal(it.text.slice(0, 1), it.left, `left 应为首字: ${it.text}`);
                    assert.equal(Array.from(it.text).slice(-1)[0], it.right, `right 应为末字: ${it.text}`);
                    assert.ok(it.leftPinyin && it.rightPinyin, `缺拼音: ${it.text}`);
                    assert.ok(it.pinyin, `缺整词拼音: ${it.text}`);
                    assert.ok(Array.isArray(it.partPinyins) && it.partPinyins.length === len, `partPinyins 缺失: ${it.text}`);
                    for (const part of it.parts) assert.ok(part.text && part.pinyin, `part 缺 text/pinyin: ${it.text}`);
                    if (len === 3) { assert.ok(it.mid && it.midPinyin, `三字词缺 mid/midPinyin: ${it.text}`); }
                }
            }
        }
    }
});

test('word-pairs: 英语 text 由左右两半组成、多词复合词用标准空格写法、且都带中文释义', () => {
    const all = readLevels('en', TOPIC_KEY).flat();
    assert.ok(all.length > 0);
    for (const it of all) {
        const joined = String(it.text || '').replace(/\s+/g, '').toLowerCase();
        assert.equal(joined, (String(it.left) + String(it.right)).toLowerCase(), `text 与 left+right 不一致: ${it.text}`);
        assert.ok(/[\u4e00-\u9fa5]/.test(String(it.zh || '')), `缺中文释义: ${it.text}`);
    }
    // 开放复合词必须是两词分写（sea lion / ice cream / water fountain…），
    // 不允许再退回 sealion / icecream 这类不规范连写。
    const spaced = all.filter(it => /\s/.test(it.text));
    assert.ok(spaced.length >= 10, `分写复合词数量异常: ${spaced.length}`);
    for (const it of spaced) {
        assert.equal(it.text, it.text.trim(), `首尾空白: ${it.text}`);
        assert.ok(!/\s{2,}/.test(it.text), `多余空白: ${it.text}`);
    }
});

test('word-pairs: 干扰黑名单不含自身另一半，且与题面凑成词的不被排除误用', () => {
    for (const lang of ['zh', 'en']) {
        const levels = readLevels(lang, TOPIC_KEY);
        const all = levels.flat();
        const byLeft = new Map();
        const byRight = new Map();
        for (const it of all) {
            if (!byLeft.has(it.left)) byLeft.set(it.left, new Set());
            byLeft.get(it.left).add(it.right);
            if (!byRight.has(it.right)) byRight.set(it.right, new Set());
            byRight.get(it.right).add(it.left);
        }
        for (const items of levels) {
            for (const it of items) {
                assert.ok(Array.isArray(it.blockedRight), `blockedRight 缺失: ${it.text}`);
                assert.ok(Array.isArray(it.blockedLeft), `blockedLeft 缺失: ${it.text}`);
                assert.ok(!it.blockedRight.includes(it.right), `blockedRight 含自身另一半: ${it.text}`);
                assert.ok(!it.blockedLeft.includes(it.left), `blockedLeft 含自身另一半: ${it.text}`);
                // 声明的黑名单确实“能与本半凑成别的词”
                for (const z of it.blockedRight) assert.ok((byLeft.get(it.left) || new Set()).has(z), `blockedRight 误列 ${it.text}+${z}`);
                for (const z of it.blockedLeft) assert.ok((byRight.get(it.right) || new Set()).has(z), `blockedLeft 误列 ${z}+${it.text}`);
            }
        }
    }
});

// ================= 模式内核 =================
function loadModes() {
    const modules = {}; const factories = {};
    const App = {
        register: (n, f) => { factories[n] = f; },
        get: (n) => { if (!modules[n] && factories[n]) { modules[n] = {}; factories[n](modules[n], App); } return modules[n]; }
    };
    globalThis.window = globalThis.window || globalThis;
    globalThis.window.__gameplayCore = loadGameplayCore(key => modules.state?.get?.(key));
    globalThis.window.innerWidth = 1024; globalThis.window.innerHeight = 768;
    globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    globalThis.document = globalThis.document || { documentElement: { style: { setProperty: () => {} } }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
    for (const m of ['js/utils.js', 'js/state.js', 'js/flying-registry.js', 'js/screen-probe.js', 'js/ordered-round.js', 'js/modes.js', 'js/modes-static.js', 'js/render.js']) {
        // eslint-disable-next-line no-eval
        eval(fs.readFileSync(path.join(ROOT, m), 'utf-8'));
    }
    App.factories = factories;
    App.modules = modules;
    return App;
}

test('pair-word 模式: 出第一个选下一个 / 出第二个选第一个，干扰不凑成别的词', () => {
    // 需要 globalThis.App 供模块内部 `App` 引用
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        const zh = JSON.parse(fs.readFileSync(path.join(DATA, 'zh', `${TOPIC_KEY}_L01.json`), 'utf-8')).items;

        state.set('language', 'zh');
        const topic = { id: 'zh-word-pairs', key: TOPIC_KEY, lang: 'zh', type: 'word-pair', playType: 'word-pair', items: zh };
        state.set('currentTopic', topic);

        // 多次随机初始化，两个方向都应出现，且题面/答案与词语两半一致
        const dirs = new Set();
        for (let i = 0; i < 40; i++) {
            const target = zh[i % zh.length];
            const mode = modes.initForTarget(target, topic);
            assert.equal(mode.id, 'pair-word');
            assert.equal(state.get('currentMode'), 'pair-word');
            const prompt = state.get('pairWordPrompt');
            const answer = state.get('pairWordAnswer');
            const dir = state.get('pairWordDirection');
            dirs.add(dir);
            if (dir === 'forward') {
                assert.equal(prompt, target.left, `forward 题面应为第一个: ${target.text}`);
                assert.equal(answer, target.right, `forward 答案应为下一个: ${target.text}`);
            } else {
                assert.equal(prompt, target.right, `backward 题面应为第二个: ${target.text}`);
                assert.equal(answer, target.left, `backward 答案应为第一个: ${target.text}`);
            }
            // 答案必可找到：空屏时第一次补发答案
            const spawn1 = mode.pickSpawn();
            assert.equal(spawn1.text, answer);
            assert.equal(spawn1._isAnswer, true);
            // 点答案判对、点别的判错（判定结果统一为对象）
            assert.equal(mode.handleClick(null, { text: answer }, answer).outcome, modes.VERDICT.CORRECT);
            assert.equal(mode.handleClick(null, { text: answer + 'X' }, answer + 'X').outcome, modes.VERDICT.WRONG);
            // 干扰项不含答案/题面，且不能和题面凑成别的词
            const wordSet = new Set(zh.map(x => x.text));
            const blockedList = dir === 'forward' ? (target.blockedRight || []) : (target.blockedLeft || []);
            const blockedSet = new Set(blockedList);
            for (const d of state.get('pairWordDistractors') || []) {
                assert.notEqual(d.text, answer);
                assert.notEqual(d.text, prompt);
                assert.ok(!blockedSet.has(d.text), `干扰项 ${d.text} 被列为黑名单`);
                const combo = dir === 'forward' ? prompt + d.text : d.text + prompt;
                assert.ok(!wordSet.has(combo), `干扰项 ${d.text} 与题面凑成别的词 ${combo}`);
            }
        }
        assert.ok(dirs.has('forward') && dirs.has('backward'), `两个方向都应出现: ${[...dirs]}`);
    } finally {
        globalThis.App = prevApp;
    }
});

test('pair-word 模式: 三字词只提示一个字，按顺序选另外两个字', () => {
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        state.set('language', 'zh');
        const zh3 = { text: '自行车', pinyin: 'zì xíng chē', parts: [{ text: '自', pinyin: 'zì' }, { text: '行', pinyin: 'xíng' }, { text: '车', pinyin: 'chē' }], left: '自', mid: '行', right: '车', leftPinyin: 'zì', midPinyin: 'xíng', rightPinyin: 'chē' };
        const items = [zh3, { text: '火车', left: '火', right: '车', leftPinyin: 'huǒ', rightPinyin: 'chē' }, { text: '汽车', left: '汽', right: '车', leftPinyin: 'qì', rightPinyin: 'chē' }];
        const topic = { id: 'zh-word-pairs', key: 'word-pairs', lang: 'zh', type: 'word-pair', playType: 'word-pair', items };
        state.set('currentTopic', topic);
        let saw = false;
        for (let i = 0; i < 60 && !saw; i++) {
            const mode = modes.initForTarget(zh3, topic);
            if ((state.get('pairWordParts') || []).length !== 3) continue;
            saw = true;
            assert.equal(state.get('pairWordNeedCount'), 2, '三字词需选 2');
            const prompt = state.get('pairWordPrompt');
            const queue = state.get('pairWordAnswerQueue') || [];
            assert.equal(queue.length, 2);
            // 待选两个按正确顺序；题面是剩下那个字
            const full = ['自', '行', '车'];
            const rest = full.filter(c => c !== prompt);
            assert.deepEqual(queue.map(q => q.text), rest, `顺序应与词语一致: ${queue.map(q => q.text)}`);
            // 点错判错
            assert.equal(mode.handleClick(null, { text: 'X' }, 'X').outcome, modes.VERDICT.WRONG);
            // 第一步选对 → 中途态(partial)；第二步选对 → 完成(correct)
            assert.equal(mode.handleClick(null, { text: queue[0].text }, queue[0].text).outcome, modes.VERDICT.PARTIAL);
            assert.equal(state.get('pairWordPicked'), 1);
            assert.equal(mode.handleClick(null, { text: queue[1].text }, queue[1].text).outcome, modes.VERDICT.CORRECT);
            assert.equal(state.get('pairWordPicked'), 2);
        }
        assert.ok(saw, '应能生成三字词题');
    } finally { globalThis.App = prevApp; }
});

test('pair-word 模式: 拼写正确后念出当前拼写正确的词语（中英）', () => {
    // announcePairWord 在 game.js；这里验证 pairWordText 携带完整词语供其朗读
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        const zh = JSON.parse(fs.readFileSync(path.join(DATA, 'zh', `${TOPIC_KEY}_L01.json`), 'utf-8')).items;
        const en = JSON.parse(fs.readFileSync(path.join(DATA, 'en', `${TOPIC_KEY}_L01.json`), 'utf-8')).items;
        for (const [lang, items] of [['zh', zh], ['en', en]]) {
            state.set('language', lang);
            const topic = { id: `${lang}-word-pairs`, key: TOPIC_KEY, lang, type: 'word-pair', playType: 'word-pair', items };
            state.set('currentTopic', topic);
            const target = items[0];
            const mode = modes.initForTarget(target, topic);
            // 选齐所有待选
            const queue = state.get('pairWordAnswerQueue') || [];
            for (const q of queue) mode.handleClick(null, { text: q.text }, q.text);
            // match-correct 后，pairWordText = 当前拼写正确的完整词语
            assert.equal(state.get('pairWordPicked'), queue.length);
            const wordText = state.get('pairWordText');
            assert.ok(wordText && wordText.length >= 1, `${lang} 缺 pairWordText`);
            assert.equal(wordText, modes.displayTextFor(target) || target.text, `${lang} 应念出完整词语`);
        }
    } finally { globalThis.App = prevApp; }
});

function createThreePartTarget() {
    const chars = ['\u8054', '\u5408', '\u56fd'];
    const pinyins = ['lián', 'hé', 'guó'];
    return {
        text: chars.join(''),
        pinyin: pinyins.join(' '),
        parts: chars.map((text, index) => ({ text, pinyin: pinyins[index] })),
        partPinyins: pinyins,
        left: chars[0],
        right: chars[2]
    };
}

function createPairWordTopic(target) {
    return {
        id: 'zh-word-pairs',
        key: TOPIC_KEY,
        lang: 'zh',
        type: 'word-pair',
        playType: 'word-pair',
        items: [target]
    };
}

test('pair-word prompt keeps every position and fills selected parts', () => {
    const render = loadRender({ showPinyin: false });
    const target = createThreePartTarget();
    const parts = target.parts.map(part => part.text);
    const pinyins = target.partPinyins;
    const word = target.text;
    const promptHTML = revealed => render.pairWordPromptHTML(parts, pinyins, revealed, '');
    const visibleText = html => html.replace(/<[^>]*>/g, '');

    assert.equal(visibleText(promptHTML([0])), `${parts[0]}??`);
    assert.equal(visibleText(promptHTML([0, 1])), `${parts[0]}${parts[1]}?`);
    assert.equal(visibleText(promptHTML([0, 1, 2])), word);
    assert.equal(visibleText(promptHTML([1])), `?${parts[1]}?`);
    assert.equal(visibleText(promptHTML([1, 0])), `${parts[0]}${parts[1]}?`);
    assert.equal((promptHTML([0]).match(/class="pair-word-placeholder"/g) || []).length, 2);
    assert.ok(promptHTML([0]).includes('data-part-index="1"'));
    assert.ok(promptHTML([0, 1]).includes('data-part-index="1"'));
    assert.ok(promptHTML([0, 1]).includes(`>${parts[1]}</span>`));
    assert.ok(!promptHTML([0, 1]).includes('pair-word-placeholder" data-part-index="1"'));
    assert.ok(!promptHTML([0, 1, 2]).includes('pair-word-placeholder'));
    assert.ok(!promptHTML([0]).includes('<ruby'));

    const enHTML = render.pairWordPromptHTML(['hot', 'dog'], [], [0], ' ');
    assert.equal(visibleText(enHTML), 'hot ?');

    const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
    assert.ok(gameSource.includes('answerQueue.slice(0, picked)'));
    assert.ok(gameSource.includes('const revealedIndexes = [hintIndex].concat(pickedIndexes);'));
    assert.ok(gameSource.includes('render.pairWordPromptHTML(parts, pinyins, revealedIndexes, separator)'));
    assert.ok(gameSource.includes('targetEl.dataset.plainText = prompt;'));
    assert.ok(gameSource.includes('targetEl.dataset.speakText = prompt;'));

    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const placeholder = css.match(/\.target-text \.pair-word-placeholder\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.match(placeholder, /color:\s*#D32F2F/);
});

test('pair-word prompt follows every hint position through all selections', () => {
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        const target = createThreePartTarget();
        const topic = createPairWordTopic(target);
        state.set('language', 'zh');
        state.set('currentTopic', topic);

        for (const hintIndex of [0, 1, 2]) {
            const originalRandom = Math.random;
            Math.random = () => hintIndex / 3;
            try { modes.initForTarget(target, topic); } finally { Math.random = originalRandom; }

            const queue = state.get('pairWordAnswerQueue');
            const expected = ['?', '?', '?'];
            expected[hintIndex] = target.parts[hintIndex].text;
            const shown = () => {
                const pickedQueue = queue.slice(0, state.get('pairWordPicked') || 0);
                const revealed = [state.get('pairWordHintIndex')].concat(pickedQueue.map(item => item.index));
                return target.parts.map((part, index) => revealed.includes(index) ? part.text : '?').join('');
            };
            assert.equal(shown(), expected.join(''), `initial hint at ${hintIndex}`);

            for (const answer of queue) {
                const verdict = modes.handleClick(null, { text: answer.text }, answer.text);
                expected[answer.index] = answer.text;
                assert.equal(shown(), expected.join(''), `selection at ${answer.index}`);
                if (answer !== queue[queue.length - 1]) assert.equal(verdict.outcome, modes.VERDICT.PARTIAL);
                else assert.equal(verdict.outcome, modes.VERDICT.CORRECT);
            }
            assert.equal(shown(), target.text);
        }
    } finally {
        globalThis.App = prevApp;
    }
});

function loadGameTarget(App, targetEl) {
    globalThis.document = globalThis.document || {
        documentElement: { style: { setProperty: () => {} } },
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => []
    };
    const noop = () => {};
    const targetDisplay = { querySelector: () => null, style: { removeProperty() {} } };
    const modules = {
        utils: {
            $: id => (id === 'target-text' ? targetEl : (id === 'target-display' ? targetDisplay : null)),
            qsa: () => []
        },
        config: {},
        events: { EVENTS: {} },
        spawn: {},
        effects: { celebrateHit: noop, showFail: noop },
        audio: { playSound: noop, speak: noop },
        ui: {},
        utilsGame: { awardCorrect: noop, awardWrong: noop },
        fighter: {},
        levels: {},
        hints: {},
        content: {},
        rushTimer: {},
        teardown: {},
        visuals: { fitTextToWidth: noop }
    };
    Object.assign(App.modules, modules);
    globalThis.getComputedStyle = () => ({ display: 'block', maxWidth: 'none', paddingLeft: '0', paddingRight: '0' });
    const source = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf-8');
    // eslint-disable-next-line no-eval
    eval(source);
    const game = {};
    App.factories.game(game, App);
    return game;
}

test('pair-word game target updates immediately on each correct click', () => {
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const state = App.get('state');
        const modes = App.get('modes');
        const target = createThreePartTarget();
        const topic = createPairWordTopic(target);
        state.set('language', 'zh');
        state.set('currentTopic', topic);
        state.set('currentTarget', target);
        state.set('gameActive', true);
        state.set('paused', false);
        state.set('showPinyin', false);
        let html = '';
        let text = '';
        const targetEl = {
            get innerHTML() { return html; },
            set innerHTML(value) {
                html = String(value);
                text = html.replace(/<[^>]*>/g, '');
            },
            get textContent() { return text; },
            set textContent(value) {
                text = String(value);
                html = text;
            },
            dataset: {},
            classList: { toggle() {} },
            querySelector: () => null,
            querySelectorAll: () => []
        };
        const game = loadGameTarget(App, targetEl);
        // 截获换题与命中动画的延迟任务，避免测试结束后访问未初始化的模块。
        game.runWhenActive = () => {};
        const originalRandom = Math.random;
        Math.random = () => 0;
        try { modes.initForTarget(target, topic); } finally { Math.random = originalRandom; }

        game.updateTargetDisplay();
        const visibleText = () => targetEl.innerHTML.replace(/<[^>]*>/g, '');
        assert.equal(visibleText(), `${target.parts[0].text}??`);

        const queue = state.get('pairWordAnswerQueue');
        const first = queue[0];
        const firstEl = {
            classList: { contains: () => false, add() {} },
            style: {},
            dataset: {},
            remove() {}
        };
        const clickPart = part => {
            const el = {
                classList: { contains: () => false, add() {} },
                style: {},
                dataset: {},
                remove() {}
            };
            return game.handleFlyingClick(el, { text: part.text }, part.text);
        };
        const firstVerdict = clickPart(first);
        assert.equal(firstVerdict.outcome, modes.VERDICT.PARTIAL);
        assert.equal(visibleText(), first.index === 1
            ? `${target.parts[0].text}${target.parts[1].text}?`
            : `${target.parts[0].text}?${target.parts[2].text}`);

        const second = queue[1];
        const secondVerdict = clickPart(second);
        assert.equal(secondVerdict.outcome, modes.VERDICT.CORRECT);
        assert.equal(targetEl.textContent, target.text);
        assert.equal(targetEl.dataset.speakText, target.text);
        assert.ok(!targetEl.textContent.includes('?'));
    } finally {
        globalThis.App = prevApp;
    }
});

function loadRender(values = {}) {
    const reg = {};
    const win = {};
    const App = {
        register(n, f) { reg[n] = f; },
        get(name) {
            if (name === 'state') return { get(key) { return values[key]; } };
            return null;
        }
    };
    const src = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf8');
    new Function('App', 'window', src)(App, win);
    const exportsObj = {};
    reg.render(exportsObj, App);
    return exportsObj;
}

test('pair-word 模式: 非 word-pair 主题不被接管', () => {
    const prevApp = globalThis.App;
    const App = loadModes();
    globalThis.App = App;
    try {
        const modes = App.get('modes');
        const state = App.get('state');
        state.set('language', 'zh');
        // 普通词语主题走原有 find/build，不强制 pair-word
        const id = modes.resolveModeId({ id: 'zh-words', type: 'word', playType: 'word', items: [{ text: '太阳' }] });
        assert.notEqual(id, 'pair-word');
        // word-pair 主题固定 pair-word
        assert.equal(modes.resolveModeId({ id: 'zh-word-pairs', type: 'word-pair', playType: 'word-pair', items: zh0() }), 'pair-word');
    } finally { globalThis.App = prevApp; }
    function zh0() { return [{ text: '太阳', left: '太', right: '阳' }]; }
});
