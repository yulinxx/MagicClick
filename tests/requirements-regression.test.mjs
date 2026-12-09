import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const AUDIO = path.join(ROOT, 'assets', 'audio');

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
function readText(file) { return fs.readFileSync(file, 'utf-8'); }
function pad(n) { return String(n).padStart(2, '0'); }

function audioTable(base, table) {
    const file = path.join(AUDIO, base, 'manifest.json');
    assert.ok(fs.existsSync(file), `${base} manifest missing`);
    return readJson(file)[table] || {};
}
function checkVoiceIn(base, table, key, relativeBase = base) {
    const entry = audioTable(base, table)[key];
    assert.ok(entry, `${relativeBase}: ${key} missing key`);
    for (const gender of ['female', 'male']) {
        const rel = typeof entry === 'string' ? entry : entry[gender];
        assert.ok(rel, `${relativeBase}: ${key} ${gender} missing value`);
        assert.match(rel, /\.(mp3|m4a)$/i);
        const file = path.join(AUDIO, base, rel);
        assert.ok(fs.existsSync(file), `${relativeBase}: ${key} ${gender} file missing`);
        assert.ok(fs.statSync(file).size > 800, `${relativeBase}: ${key} ${gender} file too small`);
    }
}

function zhPool(topic) {
    const file = path.join(DATA, 'zh', `${topic}_grade-pool.json`);
    const data = readJson(file);
    return data.items || data;
}

function enLevels(topic, levels = 10) {
    const out = [];
    for (let level = 1; level <= levels; level++) {
        const file = path.join(DATA, 'en', `${topic}_L${pad(level)}.json`);
        if (fs.existsSync(file)) out.push(...(readJson(file).items || []));
    }
    return out;
}
function zhLevels(topic, levels = 10) {
    const out = [];
    for (let level = 1; level <= levels; level++) {
        const file = path.join(DATA, 'zh', `${topic}_L${pad(level)}.json`);
        if (fs.existsSync(file)) out.push(...(readJson(file).items || []));
    }
    return out;
}
function norm(value) { return String(value || '').trim().toLowerCase(); }

function loadRender(values = {}) {
    const modules = {};
    const factories = {};
    const app = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name] || null; }
    };
    const sandbox = { App: app, window: {}, console };
    sandbox.window = sandbox;
    vm.runInNewContext(readText(path.join(ROOT, 'js', 'render.js')), sandbox);
    const render = {};
    factories.render(render, app);
    void values;
    return render;
}

function loadModes(items, target) {
    const modules = { state: {}, };
    const factories = {};
    const topic = { id: 'zh-word-pairs', key: 'word-pairs', items, type: 'word-pair', playType: 'word-pair' };
    const stateData = {
        language: 'zh',
        currentTopic: topic,
        currentTarget: target,
    };
    const state = { get(key) { return stateData[key]; }, set(key, value) { stateData[key] = value; } };
    modules.state = state;
    modules.utils = {
        shuffle(arr) { return arr; },
        randPick(arr) { return arr[0]; },
        randomizeCase(s) { return s; }
    };
    const app = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name]; }
    };
    globalThis.App = app;
    // eslint-disable-next-line no-eval
    eval(readText(path.join(ROOT, 'js', 'modes.js')));
    const modes = {};
    factories.modes(modes, app);
    modes.initForTarget(target, topic);
    return { modes, stateData };
}

// 1. English words: every level has generated voice; no level-specific silent gaps.
test('REQ1 英语学词语：L1–L10 全级英文词条双音色本地音频完整', () => {
    const words = audioTable('en-words', 'words');
    const keys = new Set(Object.keys(words).map(norm));
    const all = enLevels('words');
    assert.ok(all.length >= 700);
    for (const item of all) {
        const key = norm(item.text);
        assert.ok(keys.has(key), `en-words L* missing ${key}`);
        checkVoiceIn('en-words', 'words', key);
    }
});

// 2. English daily conversation: full accumulative pool + sentence coverage.
test('REQ2 英语日常口语：common grade-pool + sentences 录音不再缺声', () => {
    const words = audioTable('en-words', 'words');
    const wordKeys = new Set(Object.keys(words).map(norm));
    const common = readJson(path.join(DATA, 'en', 'common_grade-pool.json'));
    for (const item of common.items || common) {
        const key = norm(item.text);
        assert.ok(wordKeys.has(key), `en-common missing ${key}`);
        checkVoiceIn('en-words', 'words', key);
    }

    const sentences = audioTable('en-sentences', 'sentences');
    const sentenceKeys = new Set(Object.keys(sentences).map(norm));
    for (const item of enLevels('sentences')) {
        const key = norm(item.text);
        assert.ok(sentenceKeys.has(key), `en-sentences missing ${key}`);
        checkVoiceIn('en-sentences', 'sentences', key);
    }
});

// 3. Pair-word English: Chinese meaning + permanent hint + static/dynamic.
test('REQ3 英语拼词语：答对显示中文；左上角提示常驻；支持静态/动态', () => {
    const pairs = enLevels('word-pairs');
    assert.equal(pairs.length, 138);
    for (const item of pairs) {
        assert.ok(String(item.zh || '').trim(), `${item.text} missing zh`);
    }
    const render = loadRender();
    assert.equal(render.chineseMeaning({ text: 'hotdog', zh: '热狗', meaning: 'hot dog' }), '热狗');

    const game = readText(path.join(ROOT, 'js', 'game.js'));
    const renderSuccess = game.slice(game.indexOf('function renderPairWordSuccess'), game.indexOf('function announcePairWord'));
    assert.ok(renderSuccess.includes('render.chineseMeaning(item || {})'));
    assert.ok(renderSuccess.includes("className = 'sentence-zh sentence-zh-break pair-word-meaning'"));

    const hints = readText(path.join(ROOT, 'js', 'hints.js'));
    const showHint = hints.slice(hints.indexOf('function showHint'), hints.indexOf('function hideHint'));
    assert.ok(showHint.includes("if (mode === 'pair-word')"));
    assert.ok(showHint.includes("td.classList.remove('hint-hidden');"));
    const hideHint = hints.slice(hints.indexOf('function hideHint'), hints.indexOf('function clearHint'));
    assert.ok(hideHint.includes("if (mode === 'pair-word')"));
    const playStyleInfo = game.slice(game.indexOf('function playStyleSwitchInfo'), game.indexOf('function currentOrderStyle'));
    assert.ok(playStyleInfo.includes('isPairWord'));
    assert.ok(playStyleInfo.includes('(isOrder || isFind || isPairWord)'));

    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    assert.ok(staticLayout.includes('renderPairWordStaticBatch'));
    assert.ok(staticLayout.includes("if (m === 'pair-word') return state.get('playStyle') === 'static';"));
});

// 4. Chinese character playback: source + robust lifecycle + generated full pool.
test('REQ4 学汉字：单字录音完整，原字朗读，防止 ended/error 竞态', () => {
    const charsManifest = audioTable('zh-chars', 'letters');
    const pool = zhPool('chars');
    assert.ok(pool.length >= 3000);
    const keys = new Set(Object.keys(charsManifest));
    for (const item of pool) {
        const text = String(item.text || '').trim();
        if (!text || Array.from(text).length !== 1) continue;
        assert.ok(keys.has(text), `zh-chars missing ${text}`);
    }
    for (const key of ['美', '丽', '聪', '明', '人', '口']) checkVoiceIn('zh-chars', 'letters', key);

    const modes = readText(path.join(ROOT, 'js', 'modes.js'));
    const speak = modes.slice(modes.indexOf('function speakTextFor'), modes.indexOf('exports.speakTextFor'));
    assert.ok(speak.includes("topic.id === 'zh-chars' || topic.key === 'chars'"));
    assert.ok(speak.includes('return raw.trim();'));
    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes('if (settled) return; fallback();'));
    assert.ok(audio.includes('if (!settled) fallback();'));
});

// 4b. Chinese words: no silent words in the full zh-words pool; inspect routed directories.
test('REQ4B 学词语：全部中文词语都有本地语音，且按词长路由', () => {
    const pool = zhPool('words');
    assert.ok(pool.length >= 1500);
    const chars = new Set(Object.keys(audioTable('zh-chars', 'letters')));
    const pairs = new Set(Object.keys(audioTable('zh-word-pairs', 'words')));
    const words = new Set(Object.keys(audioTable('zh-words', 'words')));
    const idioms = new Set(Object.keys(audioTable('zh-idioms', 'words')));
    const phrases = new Set(Object.keys(audioTable('zh-phrases', 'sentences')));
    const poems = new Set(Object.keys(audioTable('zh-poems', 'sentences')));
    const all = new Set([...chars, ...pairs, ...words, ...idioms, ...phrases, ...poems]);
    const missing = [];
    for (const item of pool) {
        const text = String(item.text || '').trim();
        if (!text) continue;
        if (!all.has(text)) missing.push(text);
    }
    assert.deepEqual(missing, [], `zh-words missing audio: ${missing.slice(0, 30).join(', ')}`);
    checkVoiceIn('zh-words', 'words', '爸爸');
    checkVoiceIn('zh-words', 'words', '妈妈');
    checkVoiceIn('zh-words', 'words', '电影院');
    checkVoiceIn('zh-word-pairs', 'words', '小鱼');

    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes("if (isAllHanzi && len >= 2 && len <= 3) { out.push('zh-word-pairs'); out.push('zh-words'); out.push('zh-chars'); }"));
    assert.ok(audio.includes("if (isAllHanzi && len === 4 && !hasPunct) { out.push('zh-idioms'); out.push('zh-phrases'); out.push('zh-words'); }"));
});

// 5. Synonyms / antonyms: all single + paired content has a route to local audio.
test('REQ5 学近反义词 / 学同义词：近反义词全部可播放', () => {
    const wordKeys = new Set(Object.keys(audioTable('zh-word-pairs', 'words')));
    const charKeys = new Set(Object.keys(audioTable('zh-chars', 'letters')));
    const phraseKeys = new Set(Object.keys(audioTable('zh-phrases', 'sentences')));
    const idiomKeys = new Set(Object.keys(audioTable('zh-idioms', 'words')));
    const wordsKeys = new Set(Object.keys(audioTable('zh-words', 'words')));
    const allKeys = new Set([...wordKeys, ...charKeys, ...phraseKeys, ...idiomKeys, ...wordsKeys]);
    for (const topic of ['antonyms', 'synonyms']) {
        const items = zhPool(topic);
        assert.ok(items.length >= 50);
        for (const item of items) {
            for (const side of ['left', 'right']) {
                const value = String(item[side] || '').trim();
                if (!value) continue;
                assert.ok(allKeys.has(value), `${topic} missing audio for ${value}`);
            }
        }
    }
    checkVoiceIn('zh-word-pairs', 'words', '美丽');
    checkVoiceIn('zh-word-pairs', 'words', '丑陋');
    checkVoiceIn('zh-word-pairs', 'words', '聪明');
    checkVoiceIn('zh-word-pairs', 'words', '愚蠢');
});

// 6. Idioms + phrase groups: completion is one full playback in static + dynamic.
test('REQ6 学成语 / 词句组合：动态与静态完成后整条只播一次', () => {
    for (const [topic, base] of [['idioms', 'zh-idioms'], ['phrases', 'zh-phrases']]) {
        const pool = zhPool(topic);
        const keys = new Set(Object.keys(audioTable(base, base === 'zh-idioms' ? 'words' : 'sentences')));
        assert.ok(pool.length > 0);
        for (const item of pool) {
            const text = String(item.text || '').trim();
            assert.ok(keys.has(text), `${base} missing ${text}`);
        }
    }

    const utilsGame = readText(path.join(ROOT, 'js', 'utils-game.js'));
    const buildCorrect = utilsGame.slice(utilsGame.indexOf('exports.handleBuildCorrect'), utilsGame.indexOf('exports.handleBuildWrong'));
    assert.ok(buildCorrect.includes('audio.speakIdiom(spoken, lang(), { onDone: () => finishAndNext(700) });'));
    assert.ok(!buildCorrect.includes('audio.speakTwice(spoken'));

    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    const finish = staticLayout.slice(staticLayout.indexOf('function finishSequence'), staticLayout.indexOf('\n        });', staticLayout.indexOf('function finishSequence')));
    const ordinaryDone = finish.slice(finish.indexOf('} else {'), finish.length);
    assert.ok(ordinaryDone.includes('audio.speakIdiom(text, lang, { onDone: () => schedule(goNext, 700) });'));
    assert.ok(!ordinaryDone.includes('audio.speakTwice'));
});

// 7. Classical poetry.
test('REQ7 学古诗：全诗本地录音，完成后整首朗读', () => {
    const poems = zhPool('poems');
    const keys = new Set(Object.keys(audioTable('zh-poems', 'sentences')));
    assert.ok(poems.length >= 18);
    for (const poem of poems) {
        const text = String(poem.text || '').trim();
        assert.ok(keys.has(text), `zh-poems missing ${text}`);
        checkVoiceIn('zh-poems', 'sentences', text);
    }
    const game = readText(path.join(ROOT, 'js', 'game.js'));
    assert.ok(game.includes('exports.showFullPoem'));
    assert.ok(game.includes('audio.speakIdiom(text, lang'));
    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    assert.ok(staticLayout.includes('audio.speakIdiom(text, lang, { onDone: () => schedule(goNext, 900) });'));
});

// 8. Pinyin: standard pinyin speaking + first + symmetric static.
test('REQ8 学拼音：标准拼音发音、首页首位、静态对称美观', () => {
    const pinyinItems = zhLevels('pinyin', 3);
    assert.ok(pinyinItems.length >= 50);
    const keys = new Set(Object.keys(audioTable('zh-pinyin', 'pinyin')));
    for (const item of pinyinItems) {
        const key = String(item.text || '').trim().toLowerCase();
        assert.ok(keys.has(key), `zh-pinyin missing ${key}`);
        checkVoiceIn('zh-pinyin', 'pinyin', key);
    }
    for (const key of ['a', 'b', 'eng', 'zhi', 'ün', 'üe']) checkVoiceIn('zh-pinyin', 'pinyin', key);

    const modes = readText(path.join(ROOT, 'js', 'modes.js'));
    const speak = modes.slice(modes.indexOf('function speakTextFor'), modes.indexOf('exports.speakTextFor'));
    assert.ok(speak.includes("topic.id === 'zh-pinyin' || topic.key === 'pinyin'"));
    assert.ok(speak.includes('return raw.trim().toLowerCase();'));
    const game = readText(path.join(ROOT, 'js', 'game.js'));
    assert.ok(game.includes("speakText = standardPinyin(item.text || targetText);") || readText(path.join(ROOT, 'js', 'game.js')).includes('standardPinyin(item.text'));

    const ui = readText(path.join(ROOT, 'js', 'ui.js'));
    assert.ok(ui.includes('visibleTopics.sort'));
    assert.ok(ui.includes("a.id === 'zh-pinyin' || a.key === 'pinyin' || a.name === '学拼音'"));
    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    assert.ok(staticLayout.includes("((state.get('currentTopic') || {}).id === 'zh-pinyin' && state.get('currentMode') === 'static-find')"));
    assert.ok(staticLayout.includes('const lastRowOffset'));
    assert.ok(staticLayout.includes('el._jx = 0;'));
    assert.ok(staticLayout.includes('el._jy = 0;'));
});

// 9. Pair-word details: voice + static/dynamic + unambiguous choices.
test('REQ9 拼词语：完整词发音、静态/动态、每批无重复歧义', () => {
    checkVoiceIn('zh-word-pairs', 'words', '小鱼');
    checkVoiceIn('zh-word-pairs', 'words', '小猫');
    checkVoiceIn('en-word-pairs', 'words', 'hotdog');
    checkVoiceIn('en-word-pairs', 'words', 'sunrise');

    const target = { text: '小鱼', left: '小', right: '鱼', parts: [{ text: '小' }, { text: '鱼' }] };
    const other = { text: '小熊', left: '小', right: '熊', parts: [{ text: '小' }, { text: '熊' }] };
    // The requested conceptual check: sharing 小 means 熊 must not coexist with correct 鱼 after prompt 小.
    const originalRandom = Math.random;
    Math.random = () => 0;
    let loaded;
    try { loaded = loadModes([target, other], target); } finally { Math.random = originalRandom; }
    assert.equal(loaded.stateData.pairWordPrompt, '小');
    assert.equal(loaded.stateData.pairWordAnswerQueue[0].text, '鱼');
    assert.ok(!loaded.stateData.pairWordDistractors.some(d => d.text === '熊'), '熊 would make 小熊 a second correct choice');

    const game = readText(path.join(ROOT, 'js', 'game.js'));
    assert.ok(game.includes("if (state.get('currentMode') === 'pair-word') spawn.clearFlyingItems?.();"));
    assert.ok(game.includes('audio.speak(speakText, lang, { kind: \'word\' })'));
    const replayStart = game.indexOf('// 拼词语：重听当前完整词');
    const replay = game.slice(replayStart, game.indexOf('// 拼一拼 / 静态排序', replayStart));
    assert.ok(replay.includes("const wordText = state.get('pairWordSpeakText') || state.get('pairWordText') || text;"));
    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes("if (prefix === 'zh') out.push('zh-word-pairs');"));
    assert.ok(audio.includes("else if (prefix === 'en') { out.push('en-words'); out.push('en-word-pairs'); }"));
});

// 10. English reading generated for actual content; reproducible script + translations.
test('REQ10 English 语音生成：英语各主题音频 + 可重复脚本 + 中文释义来源', () => {
    checkVoiceIn('en-word-pairs', 'words', 'hotdog');
    checkVoiceIn('en-word-pairs', 'words', 'waterfall');
    checkVoiceIn('en-word-pairs', 'words', 'icecream');
    const script = readText(path.join(ROOT, 'scripts', 'gen-missing-speech.py'));
    for (const needle of ['en-words', 'en-sentences', 'en-word-pairs', 'en-common', 'common_grade-pool', 'EN_VOICES', 'ZH_VOICES', 'GENDERS']) {
        assert.ok(script.includes(needle), `gen-missing-speech missing ${needle}`);
    }
    const translations = readText(path.join(ROOT, 'scripts', 'sources', 'en_compound_zh.tsv'));
    assert.ok(translations.includes('hotdog\t热狗'));
    assert.ok(translations.includes('waterfall\t瀑布'));
    const generator = readText(path.join(ROOT, 'scripts', 'gen-word-pairs.cjs'));
    assert.ok(generator.includes('en_compound_zh.tsv'));
    assert.ok(generator.includes('zh'));
});
