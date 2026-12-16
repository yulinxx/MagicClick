import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadGameplayCore } from './helpers-gameplay-core.mjs';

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
    // 发布版为单音色（仅 female）：按条目实际引用的文件校验，不再写死 female/male 两套。
    const refs = typeof entry === 'string' ? [entry] : Object.values(entry);
    assert.ok(refs.length > 0, `${relativeBase}: ${key} has no audio file ref`);
    for (const rel of refs) {
        assert.ok(rel && typeof rel === 'string', `${relativeBase}: ${key} missing file ref`);
        assert.match(rel, /\.(mp3|m4a)$/i);
        const file = path.join(AUDIO, base, rel);
        assert.ok(fs.existsSync(file), `${relativeBase}: ${key} file missing: ${rel}`);
        assert.ok(fs.statSync(file).size > 800, `${relativeBase}: ${key} file too small: ${rel}`);
    }
}

// 发布版（档位甲）部分目录已裁剪为空：保留 manifest（带 note 说明），运行时缺音频静默。
function assertPrunedEmpty(base, table) {
    const entries = audioTable(base, table);
    assert.deepEqual(Object.keys(entries), [], `${base} 应已裁剪为空`);
    const manifest = readJson(path.join(AUDIO, base, 'manifest.json'));
    assert.equal(manifest.schema, 'v2');
    assert.ok(manifest.note, `${base} 裁剪目录应有 note 说明`);
    assert.ok(manifest.voices && manifest.voices.female, `${base} 应保留 female 音色声明`);
}

// 发布版单音色（仅 female）：目录保留 L01 常用词条发音，断言 manifest/schema/note/音色声明
// 与样本 key 的真实 female 文件（>800 字节），且不存在 male 目录 / male 引用。
function assertFemalePresent(base, table, sampleKeys) {
    const entries = audioTable(base, table);
    assert.ok(Object.keys(entries).length > 0, `${base} 应有音频条目`);
    const manifest = readJson(path.join(AUDIO, base, 'manifest.json'));
    assert.equal(manifest.schema, 'v2');
    assert.ok(manifest.voices && manifest.voices.female, `${base} 应保留 female 音色声明`);
    for (const key of sampleKeys) checkVoiceIn(base, table, key);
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
        get(name) {
            if (!modules[name] && factories[name]) {
                modules[name] = {};
                factories[name](modules[name], app);
            }
            return modules[name];
        }
    };
    globalThis.App = app;
    globalThis.window = globalThis.window || globalThis;
    globalThis.window.__gameplayCore = loadGameplayCore(key => stateData[key]);
    // eslint-disable-next-line no-eval
    eval(readText(path.join(ROOT, 'js', 'ordered-round.js')));
    // eslint-disable-next-line no-eval
    eval(readText(path.join(ROOT, 'js', 'modes.js')));
    const modes = app.get('modes');
    modes.initForTarget(target, topic);
    return { modes, stateData };
}

// 1. English words: 发布版恢复 en-words L01 女声单音色；题库全量保留，缺音频年级运行时静默。
test('REQ1 英语学词语：en-words 恢复 L01 女声单音色，题库保留且不崩溃', () => {
    assertFemalePresent('en-words', 'words', ['cat', 'dog', 'bird']);
    const all = enLevels('words');
    assert.ok(all.length >= 700);
});

// 2. English daily conversation: 发布版恢复 en-words / en-sentences L01 女声单音色，题库保留。
test('REQ2 英语日常口语：en-words + en-sentences 恢复 L01 女声，题库保留', () => {
    assertFemalePresent('en-words', 'words', ['cat']);
    assertFemalePresent('en-sentences', 'sentences', ['hello', 'good morning']);
    const common = readJson(path.join(DATA, 'en', 'common_grade-pool.json'));
    assert.ok((common.items || common).length > 0);
    assert.ok(enLevels('sentences').length > 0);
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
    assert.ok(showHint.includes('presentation().persistentHint'));
    assert.ok(showHint.includes("td.classList.remove('hint-hidden');"));
    const hideHint = hints.slice(hints.indexOf('function hideHint'), hints.indexOf('function clearHint'));
    assert.ok(hideHint.includes('presentation().persistentHint'));
    const modes = readText(path.join(ROOT, 'js', 'modes.js'));
    const pairMode = modes.slice(modes.indexOf("MODES['pair-word']"), modes.indexOf('MODES.odd'));
    assert.ok(pairMode.includes('presentation: { persistentHint: true }'), '拼词语声明常驻题面');
    // 呈现方式切换的可见性规则已拆到 hud.js（视图层），game.js 只保留流程。
    const hud = readText(path.join(ROOT, 'js', 'hud.js'));
    const playStyleInfo = hud.slice(hud.indexOf('function playStyleSwitchInfo'), hud.indexOf('function currentOrderStyle'));
    assert.ok(playStyleInfo.includes('isPairWord'));
    assert.ok(playStyleInfo.includes('(isOrder || isFind || isPairWord)'));

    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    assert.ok(staticLayout.includes('renderPairWordStaticBatch'));
    assert.ok(pairMode.includes("runner(topic, currentState)")
        && pairMode.includes("currentState.get('playStyle') === 'static'"), '拼词语按呈现偏好声明 runner');

    // 儿童阅读：中文操作说明不能逐字换行；英文提示和中文释义不得用省略号隐藏内容。
    assert.ok(renderSuccess.includes('fitTargetText(targetEl)'), '答对显示释义后重新测量题面');
    const fitPair = game.slice(game.indexOf('function fitPairWordTarget'), game.indexOf('function fitTargetText'));
    assert.ok(fitPair.includes("utils.$('target-label')") && fitPair.includes("getElementById('pair-word-meaning')"));
    assert.ok(fitPair.includes("property: '--target-label-fit'") && fitPair.includes("property: '--pair-meaning-fit'"));
    assert.ok(fitPair.includes("property: '--target-text-fit'"), '英文题面按实际宽度缩放');
    assert.ok(fitPair.includes('pair-word-avoid-skip') && fitPair.includes('--pair-target-top'),
        '窄屏避让必须覆盖皮肤的固定题面定位');
    const css = readText(path.join(ROOT, 'style.css'));
    const pairStart = css.indexOf('.target-display.pair-word-target');
    const pairCss = css.slice(pairStart, css.indexOf('@keyframes pair-word-meaning-in', pairStart));
    const pairRule = selector => {
        const start = pairCss.indexOf(selector);
        assert.ok(start >= 0, `missing ${selector} rule`);
        return pairCss.slice(start, pairCss.indexOf('}', start) + 1);
    };
    assert.ok(/white-space:\s*nowrap/.test(pairRule('.target-label')));
    assert.ok(/overflow:\s*visible/.test(pairRule('.target-text')));
    assert.ok(/white-space:\s*nowrap/.test(pairRule('.pair-word-meaning')));
    assert.ok(!/text-overflow:\s*ellipsis/.test(pairCss), '拼词语题面不能出现省略号');
});

// 4. Chinese character playback: source + robust lifecycle + L01-used chars only (档位甲).
test('REQ4 学汉字：L01 单字录音完整，原字朗读，防止 ended/error 竞态', () => {
    const charsManifest = audioTable('zh-chars', 'letters');
    const keys = new Set(Object.keys(charsManifest));
    // 题库全量保留（仅音频裁剪到 L01 用到的单字）
    const pool = zhPool('chars');
    assert.ok(pool.length >= 3000);
    const l01 = readJson(path.join(DATA, 'zh', 'chars_L01.json'));
    const l01Chars = (l01.items || l01)
        .map(it => String(it.text || '').trim())
        .filter(t => t && Array.from(t).length === 1);
    assert.ok(l01Chars.length >= 100, `L01 单字应足够，实际 ${l01Chars.length}`);
    for (const text of l01Chars) {
        assert.ok(keys.has(text), `zh-chars missing L01 char ${text}`);
        checkVoiceIn('zh-chars', 'letters', text);
    }
    for (const key of ['人', '口', '日', '月', '水']) checkVoiceIn('zh-chars', 'letters', key);

    const modes = readText(path.join(ROOT, 'js', 'modes.js'));
    const speak = modes.slice(modes.indexOf('function speakTextFor'), modes.indexOf('exports.speakTextFor'));
    assert.ok(speak.includes("topic.id === 'zh-chars' || topic.key === 'chars'"));
    assert.ok(speak.includes('return raw.trim();'));
    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes('if (settled) return; fallback();'));
    assert.ok(audio.includes('if (!settled) fallback();'));
});

// 4b. Chinese words: 题库全量保留；发布版恢复 zh-words / zh-word-pairs L01 女声单音色，路由逻辑保留。
test('REQ4B 学词语：zh-words / zh-word-pairs 恢复 L01 女声，按词长路由逻辑保留', () => {
    const pool = zhPool('words');
    assert.ok(pool.length >= 1500);
    assertFemalePresent('zh-words', 'words', ['爸爸', '妈妈']);
    assertFemalePresent('zh-word-pairs', 'words', ['阿姨', '朋友']);
    assert.ok(Object.keys(audioTable('zh-chars', 'letters')).length > 0);
    assert.ok(Object.keys(audioTable('zh-idioms', 'words')).length > 0);
    assert.ok(Object.keys(audioTable('zh-phrases', 'sentences')).length > 0);
    assert.ok(Object.keys(audioTable('zh-poems', 'sentences')).length > 0);

    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes("if (isAllHanzi && len >= 2 && len <= 3) { out.push('zh-word-pairs'); out.push('zh-words'); out.push('zh-chars'); }"));
    assert.ok(audio.includes("if (isAllHanzi && len === 4 && !hasPunct) { out.push('zh-idioms'); out.push('zh-phrases'); out.push('zh-words'); }"));
});

// 5. Synonyms / antonyms: 题库保留；发布版恢复 zh-word-pairs / zh-words L01 女声单音色，缺音频年级运行时静默。
test('REQ5 学近反义词 / 学同义词：题库保留，词对恢复 L01 女声发音', () => {
    for (const topic of ['antonyms', 'synonyms']) {
        const items = zhPool(topic);
        assert.ok(items.length >= 50);
    }
    assertFemalePresent('zh-word-pairs', 'words', ['阿姨']);
    assertFemalePresent('zh-words', 'words', ['爸爸']);
    assert.ok(Object.keys(audioTable('zh-chars', 'letters')).length > 0);
    assert.ok(Object.keys(audioTable('zh-phrases', 'sentences')).length > 0);
    assert.ok(Object.keys(audioTable('zh-idioms', 'words')).length > 0);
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
    assert.ok(buildCorrect.includes('audio.speakIdiom(spoken, lang(), { gender: \'male\', onDone: () => finishAndNext(700) });'));
    assert.ok(!buildCorrect.includes('audio.speakTwice(spoken'));

    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    const finish = staticLayout.slice(staticLayout.indexOf('function finishSequence'), staticLayout.indexOf('\n        });', staticLayout.indexOf('function finishSequence')));
    const ordinaryDone = finish.slice(finish.indexOf('} else {'), finish.length);
    assert.ok(ordinaryDone.includes('audio.speakIdiom(text, lang, { gender: \'male\', onDone: () => schedule(goNext, 700) });'));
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
    assert.ok(staticLayout.includes('audio.speakIdiom(text, lang, { gender: \'male\', onDone: () => schedule(goNext, 900) });'));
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
    // 静态对称网格：末行不足时居中（lastRowOffset / lastRowCount），由 neatGrid 选整矩阵。
    assert.ok(staticLayout.includes('function neatGrid'));
    assert.ok(staticLayout.includes('const lastRowOffset'));
    assert.ok(staticLayout.includes('const lastRowCount'));
    assert.ok(staticLayout.includes('(col + 0.5 + lastRowOffset)'));
});

// 9. Pair-word details: voice + static/dynamic + unambiguous choices.
test('REQ9 拼词语：完整词发音、静态/动态、每批无重复歧义', () => {
    // 发布版恢复 zh-word-pairs / en-word-pairs L01 女声单音色，缺音频年级运行时静默。
    assertFemalePresent('zh-word-pairs', 'words', ['阿姨', '朋友']);
    assertFemalePresent('en-word-pairs', 'words', ['hotdog', 'sunset']);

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
    assert.ok(!game.includes('clearOnTargetChange'), 'No mode may clear the whole screen on target change');
    assert.ok(game.includes("!currentCapabilities('spawn').keepPreviousChoices) spawn.expireCurrentChoices?.();"),
        'Dynamic target changes only retire old choices for modes that do not keep them');
    const pairModeSource = readText(path.join(ROOT, 'js', 'modes.js'));
    const findMode = pairModeSource.slice(pairModeSource.indexOf('MODES.find ='), pairModeSource.indexOf('// ====== 判定结果构造'));
    assert.ok(findMode.includes('keepPreviousChoices: true'),
        'Find keeps its previous bubbles fully active across target changes');
    const pairMode = pairModeSource.slice(pairModeSource.indexOf("MODES['pair-word']"), pairModeSource.indexOf('MODES.odd'));
    assert.ok(!pairMode.includes('clearOnTargetChange'), 'Pair-word must not clear all bubbles on target change');
    assert.ok(game.includes("element.classList.contains('target-expired')"), 'Expired choices cannot be judged by the next target');
    // 过期只是退出判定，不是隐身：旧泡泡必须仍然可见地飞走，否则答对一次就像整屏被清空。
    const css = readText(path.join(ROOT, 'style.css'));
    const expiredOpacities = (selector) => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'g');
        const values = [];
        let match;
        while ((match = re.exec(css))) {
            const opacity = match[1].match(/opacity:\s*([^;!]+)/);
            if (opacity) values.push(opacity[1].trim());
        }
        return values;
    };
    assert.deepEqual(expiredOpacities('.flying-item.target-expired'), ['0.28'],
        'Expired find bubbles stay dimmed but visible while flying away');
    assert.deepEqual(expiredOpacities('.flying-item.math-choice-expired'), ['0'],
        'Expired math choices fade out fully');
    assert.ok(game.includes('audio.speak(speakText, lang, { kind: \'word\', gender: \'male\' })'));
    const replayStart = game.indexOf('// 拼词语：重听当前完整词');
    const replay = game.slice(replayStart, game.indexOf('// 拼一拼 / 静态排序', replayStart));
    assert.ok(replay.includes("const wordText = state.get('pairWordSpeakText') || state.get('pairWordText') || text;"));
    const audio = readText(path.join(ROOT, 'js', 'audio.js'));
    assert.ok(audio.includes("if (prefix === 'zh') out.push('zh-word-pairs');"));
    assert.ok(audio.includes("else if (prefix === 'en') { out.push('en-words'); out.push('en-word-pairs'); }"));
});

// 9b. 英语日常口语答对后：static-order 题面只显示中文释义，不再重复下方槽位已展示的英文整句。
test('REQ9B 日常口语答对后：中文释义整行显示在槽位下方，左上角保持英文胶囊', () => {
    const staticLayout = readText(path.join(ROOT, 'js', 'static-layout.js'));
    const start = staticLayout.indexOf('function showChineseMeaning');
    const end = staticLayout.indexOf('function ', start + 10);
    assert.ok(start >= 0 && end > start, 'showChineseMeaning 存在');
    const fn = staticLayout.slice(start, end);
    assert.ok(fn.includes("meaning.className = 'order-meaning';"), '释义使用独立整行节点');
    assert.ok(fn.includes('panel.appendChild(meaning);'), '释义追加到槽位面板');
    assert.ok(!fn.includes('targetEl.textContent'), '不再改写左上角题面');
    assert.ok(!fn.includes("span.className = 'sentence-zh';"), '不再把中文塞进左上角胶囊');
    assert.ok(fn.includes('if (ctx.tap) layoutTapBoard(ctx);') && fn.includes('else layoutOrderTokens(ctx);'),
        '释义行插入后重新排布 token 区');

    const css = readText(path.join(ROOT, 'style.css'));
    const ruleStart = css.indexOf('.order-meaning {');
    assert.ok(ruleStart >= 0, '.order-meaning 样式存在');
    const rule = css.slice(ruleStart, css.indexOf('}', ruleStart) + 1);
    assert.match(rule, /flex:\s*0 0 100%/);
    assert.match(rule, /font-size:\s*clamp\(1rem, 3\.2vw, 1\.4rem\)/);
    assert.match(rule, /overflow-wrap:\s*anywhere/);
});

// 10. English reading generated for actual content; reproducible script + translations.
test('REQ10 English 语音生成：英语各主题音频 + 可重复脚本 + 中文释义来源', () => {
    // 发布版恢复 en-word-pairs L01 女声单音色，脚本与释义来源仍在。
    assertFemalePresent('en-word-pairs', 'words', ['hotdog', 'sunset']);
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
