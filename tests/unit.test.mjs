import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameActions, bindGameActions } from './helpers-gameplay-core.mjs';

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
            const graded = topic.levels.some(l => l.sliceTo != null);
            let sum = 0;
            for (const lv of topic.levels) {
                const d = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
                // 年级档位共用一个词池，count 是该级累计取用的前缀长度
                const count = lv.sliceTo != null ? Math.min(lv.sliceTo, d.items.length) : d.items.length;
                assert.equal(count, lv.count);
                if (!graded) sum += count;
            }
            if (graded) {
                const pool = JSON.parse(fs.readFileSync(path.join(DATA, topic.levels[0].file), 'utf-8'));
                assert.equal(pool.items.length, topic.totalItems, '年级词池条目数应等于 totalItems');
                assert.equal(topic.levels[topic.levels.length - 1].sliceTo, topic.totalItems, '最高年级应覆盖全部词条');
            } else {
                assert.equal(sum, topic.totalItems);
            }
        }
    }
});

test('年级级数：词汇/句子/词组/汉字等均为幼儿园→初三 10 档 + 随机', () => {
    const grades = ['幼儿园', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三'];
    const targetKeys = [
        ['en', 'words', 'en-words'],
        ['en', 'common', 'en-common'],
        ['en', 'sentences', 'en-sentences'],
        ['en', 'word-pairs', 'en-word-pairs'],
        ['zh', 'chars', 'zh-chars'],
        ['zh', 'idioms', 'zh-idioms'],
        ['zh', 'words', 'zh-words'],
        ['zh', 'phrases', 'zh-phrases'],
        ['zh', 'poems', 'zh-poems'],
        ['zh', 'antonyms', 'zh-antonyms'],
        ['zh', 'synonyms', 'zh-synonyms'],
        ['zh', 'word-pairs', 'zh-word-pairs']
    ];
    for (const [lang, key, id] of targetKeys) {
        const topic = manifest.languages[lang].topics[key];
        assert.equal(topic.id, id);
        assert.equal(topic.totalLevels, 10, `${id} 应有 10 档`);
        assert.equal(topic.levels.length, 10, `${id} levels 应有 10 档`);
        assert.deepEqual(topic.levels.map(l => l.anchor), grades, `${id} 年级标签不对`);
        assert.deepEqual(topic.levels.map(l => l.grade), grades, `${id} grade 标签不对`);
        assert.ok(topic.levels.every(l => l.count > 0), `${id} 每档应有内容`);
        assert.ok(!topic.noAppRandom, `${id} 必须显示随机档`);

        if (topic.levels.every(l => l.sliceTo != null)) {
            // 累计词池：每级取「最简单到本年级」的前缀，逐级不减；最高级覆盖全部。
            assert.ok(topic.levels.every(l => l.sliceTo > 0), `${id} 缺少累计词池切片`);
            for (let i = 1; i < topic.levels.length; i++) {
                assert.ok(topic.levels[i].sliceTo >= topic.levels[i - 1].sliceTo, `${id} 年级词池必须逐级不减`);
            }
            assert.equal(topic.levels[topic.levels.length - 1].sliceTo, topic.totalItems, `${id} 最高年级应覆盖全部词条`);
        } else {
            // 独立分级：每年级一个文件，跨级不重复，不是同一份词表切片。
            assert.ok(topic.levels.every(l => !l.sliceTo), `${id} 独立分级不应混入 sliceTo`);
            assert.equal(new Set(topic.levels.map(l => l.file)).size, 10, `${id} 每档应有独立文件`);
        }
    }
    // DataLoader 必须按 sliceTo 截取；随机档 loadRange 必须去重
    const loaderSrc = fs.readFileSync(path.join(ROOT, 'js', 'data-loader.js'), 'utf-8');
    assert.ok(loaderSrc.includes('data.items.slice(0, lvEntry.sliceTo)'));
    assert.ok(loaderSrc.includes('跨级合并会重复'));
    const levelsSrc = fs.readFileSync(path.join(ROOT, 'js', 'levels.js'), 'utf-8');
    assert.ok(levelsSrc.includes("src.some(l => l.sliceTo != null || l.grade)"), '年级级数须以 manifest 为准');
});

test('年级级数：英语句子每个年级独立出题，高年级句子不再是低年级重复，平均长度逐级提升', () => {
    const topic = manifest.languages.en.topics.sentences;
    const seen = new Set();
    const avgLengths = [];
    for (const lv of topic.levels) {
        const data = JSON.parse(fs.readFileSync(path.join(DATA, lv.file), 'utf-8'));
        const words = data.items.map(it => String(it.text).trim().split(/\s+/).filter(Boolean).length);
        assert.ok(words.length > 0);
        avgLengths.push(words.reduce((a, b) => a + b, 0) / words.length);
        assert.ok(Math.max(...words) > Math.min(...words), `${lv.grade} 应有长度变化`);
        for (const it of data.items) {
            const key = it.text.trim().toLowerCase();
            assert.ok(!seen.has(key), `跨级重复句子: ${it.text}`);
            seen.add(key);
        }
    }
    for (let i = 1; i < avgLengths.length; i++) {
        assert.ok(avgLengths[i] >= avgLengths[i - 1], `${topic.levels[i].grade} 平均句长不应低于上一年级: ${avgLengths}`);
    }
    assert.ok(avgLengths[avgLengths.length - 1] >= avgLengths[0] * 4, `高年级句子应明显变长: ${avgLengths}`);
});

test('年级级数：技能阶梯也补年级标签（字母 / 拼音 / 数字 / 已有分段）', () => {
    const grades = ['幼儿园', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三'];
    for (const [lang, key, id] of [
        ['en', 'alphabet', 'en-alphabet'],
        ['zh', 'pinyin', 'zh-pinyin'],
        ['zh', 'numbers', 'zh-numbers']
    ]) {
        const topic = manifest.languages[lang].topics[key];
        assert.equal(topic.id, id);
        assert.ok(topic.levels.length >= 1, `${id} 需要真实 levels`);
        assert.equal(topic.totalLevels, topic.levels.length);
        assert.ok(topic.levels[0].grade === grades[0], `${id} 应从幼儿园开始`);
        assert.ok(grades.includes(topic.levels[topic.levels.length - 1].grade), `${id} 最高档应带年级标签`);
        for (let i = 1; i < topic.levels.length; i++) {
            assert.ok(grades.indexOf(topic.levels[i].grade) >= grades.indexOf(topic.levels[i - 1].grade), `${id} 年级顺序不对`);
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

test('中文词语 L1：200 个常用启蒙词，与人工审核词表一致', () => {
    const source = fs.readFileSync(path.join(ROOT, 'scripts', 'sources', 'words_L01.tsv'), 'utf-8')
        .split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#'))
        .map(line => line.split('\t')[0].trim());
    const data = JSON.parse(fs.readFileSync(path.join(DATA, 'zh', 'words_L01.json'), 'utf-8'));
    assert.equal(source.length, 200);
    assert.equal(new Set(source).size, 200);
    assert.equal(data.items.length, 200);
    assert.deepEqual(data.items.map(it => it.text), source);
    for (const item of data.items) {
        assert.ok(item.pinyin, `${item.text} 缺少拼音`);
        assert.ok(item.meaning, `${item.text} 缺少英文释义`);
    }
    for (const hard of ['教授', '哲学', '会计', '律师', '程序员', '空间站']) {
        assert.ok(!source.includes(hard), `一级不应放偏难词：${hard}`);
    }
});

test('中文词语 L1–L8：不含临时叠字和句法片段，跨等级不重复', () => {
    const invalid = new Set([
        '小小', '大大', '快快', '笑笑', '看看', '听听', '说说', '好好', '美美',
        '甜甜', '香香', '暖暖', '冷冷', '热热', '静静', '亮亮', '干干', '湿湿',
        '软软', '硬硬', '轻轻', '重重', '越来越', '也是', '有的', '正是', '不是',
        '还有', '是不是', '不得不', '中的', '得了', '有所', '有着', '一部分',
        '一方面', '一阵', '中国梦'
    ]);
    const all = new Set();
    for (let level = 1; level <= 8; level++) {
        const file = path.join(DATA, 'zh', `words_L0${level}.json`);
        const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
        for (const item of data.items) {
            assert.ok(!invalid.has(item.text), `L${level} 存在非稳定词语：${item.text}`);
            assert.ok(!all.has(item.text), `跨级重复：${item.text}`);
            all.add(item.text);
        }
    }
    // 不能把所有 AA 叠字一刀切：这些是规范、常用的词。
    for (const valid of ['爸爸', '妈妈', '星星', '慢慢', '常常', '刚刚', '纷纷']) {
        assert.ok(all.has(valid), `误伤正常叠词：${valid}`);
    }
});

test('英语字母：题卡保留例词，但朗读只能是字母本身（且不含 capital）', () => {
    const alphabet = JSON.parse(fs.readFileSync(path.join(DATA, 'en', 'alphabet_L01.json'), 'utf-8'));
    assert.equal(alphabet.items.length, 26);
    for (const item of alphabet.items) {
        assert.match(item.text, /^[A-Z]$/);
        assert.ok(item.word, `${item.text} 缺少装饰例词`);
        // 回归约束：不能把 item.word 当作英语字母题的朗读文本。
        const speechText = item.text;
        assert.equal(speechText, item.text);
        assert.notEqual(speechText, item.word);
    }
    // 三级：小写 / 大写 / 随机
    const levels = ['L01', 'L02', 'L03'].map(lv =>
        JSON.parse(fs.readFileSync(path.join(DATA, 'en', `alphabet_${lv}.json`), 'utf-8')));
    assert.deepEqual(levels.map(d => d.caseMode), ['lowercase', 'uppercase', 'random']);

    const modesSource = fs.readFileSync(path.join(ROOT, 'js', 'modes.js'), 'utf-8');
    const speechFn = modesSource.slice(modesSource.indexOf('function speakTextFor'), modesSource.indexOf('exports.speakTextFor'));
    // 学字母交给 TTS 的必须是小写单字母：系统 TTS 会把大写单字母念成 "capital A"。
    assert.ok(speechFn.includes('return shown.toLowerCase();'));
    assert.ok(!speechFn.includes('toUpperCase()'));

    const audioSource = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf-8');
    const normalizeFn = audioSource.slice(
        audioSource.indexOf('function normalizeSpeechText'),
        audioSource.indexOf('const WORD_AUDIO_BASE'));
    assert.ok(normalizeFn.includes('return one.toLowerCase();'));
    // 不允许再把字母转成大写送给 TTS（那就是 capital X 的来源）
    assert.ok(!audioSource.includes('one.toUpperCase()'));
});

test('英语录音：单词/常用词/口语本地双音色，清单完整', () => {
    // 发布版 en-words / en-sentences 提供男女双音色；缺音频年级运行时静默。
    for (const [dir, table, samples] of [['en-words', 'words', ['cat', 'dog']], ['en-sentences', 'sentences', ['hello', 'good morning']]]) {
        const dirAbs = path.join(ROOT, 'assets', 'audio', dir);
        const m = JSON.parse(fs.readFileSync(path.join(dirAbs, 'manifest.json'), 'utf-8'));
        assert.equal(m.schema, 'v2', dir + ' 应为 v2 清单');
        assert.ok(Object.keys(m[table]).length > 0, dir + ' 应有音频条目');
        assert.ok(m.voices && m.voices.female, dir + ' 应有 female 音色声明');
        assert.ok(m.voices && m.voices.male, dir + ' 应有 male 音色声明');
        assert.ok(fs.existsSync(path.join(dirAbs, 'female')), dir + ' 应有 female 目录');
        assert.ok(fs.existsSync(path.join(dirAbs, 'male')), dir + ' 应有 male 目录');
        for (const key of samples) {
            const entry = m[table][key];
            assert.ok(entry && entry.female, `${dir}: 样本 ${key} 应有 female`);
            assert.ok(entry && entry.male, `${dir}: 样本 ${key} 应有 male`);
            for (const rel of [entry.female, entry.male]) {
                const abs = path.join(dirAbs, rel);
                assert.ok(fs.existsSync(abs), `${dir}: 缺少 ${key} 录音 ${rel}`);
                assert.ok(fs.statSync(abs).size > 800, `${dir}: ${key} 录音过小 ${rel}`);
            }
        }
    }
    // 题库仍保留（仅裁剪音频到 L01）
    const expectWords = new Set();
    for (let level = 1; level <= 10; level++) {
        const f = 'words_L' + String(level).padStart(2, '0') + '.json';
        JSON.parse(fs.readFileSync(path.join(DATA, 'en', f), 'utf-8')).items
            .forEach(it => expectWords.add(String(it.text).trim().toLowerCase()));
    }
    JSON.parse(fs.readFileSync(path.join(DATA, 'en', 'common_grade-pool.json'), 'utf-8'));
    assert.ok(expectWords.size >= 700, '英语词库应保留');

    // 学字母：26 个字母都有 female / male 同名 mp3 录音
    const letterDir = path.join(ROOT, 'assets', 'audio', 'en-alphabet');
    const letters = JSON.parse(fs.readFileSync(path.join(letterDir, 'manifest.json'), 'utf-8')).letters;
    const expectLetters = 'abcdefghijklmnopqrstuvwxyz'.split('');
    assert.deepEqual(Object.keys(letters).sort(), expectLetters);
    for (const ch of expectLetters) {
        const entry = letters[ch];
        assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `${ch} 应为 v2 映射`);
        for (const g of ['female', 'male']) {
            assert.equal(entry[g], `${g}/${ch}.mp3`, `${ch} ${g} 路径应为同名 mp3`);
            assert.ok(fs.existsSync(path.join(letterDir, entry[g])), `缺少字母录音：${ch} ${g}`);
        }
    }
    const subs = fs.readdirSync(letterDir).filter(x => fs.statSync(path.join(letterDir, x)).isDirectory()).sort();
    assert.deepEqual(subs, ['female', 'male'], 'en-alphabet 应有 female / male 子目录');
    for (const g of ['female', 'male']) {
        const stray = fs.readdirSync(path.join(letterDir, g)).filter(x => !/^[a-z]\.mp3$/i.test(x));
        assert.deepEqual(stray, [], `en-alphabet/${g} 里不应有其它文件`);
    }
});

test('英语发音：已有本地音频有效，新增词条缺音频时静默，并随发布目录复制', () => {
    const audioRoot = path.join(ROOT, 'assets', 'audio');
    const checked = new Set();

    function readEn(file) {
        return JSON.parse(fs.readFileSync(path.join(DATA, 'en', file), 'utf-8'));
    }
    function speechKey(item) {
        return item.text.trim().replace(/\s+/g, ' ').toLowerCase();
    }
    function checkValidRecordedAsset(audioDir, entry, minBytes, label) {
        // v1 是单个文件名字符串；v2 是 { female, male }，两种都要逐条校验
        const files = typeof entry === 'string' ? [entry]
            : (entry && typeof entry === 'object' ? ['female', 'male'].map(g => entry[g]) : []);
        assert.ok(files.length > 0 && files.every(f => typeof f === 'string' && f),
            `缺少发音映射：${label}`);
        for (const file of files) {
            assert.match(file, /\.(mp3|m4a)$/);
            const abs = path.join(audioDir, file);
            assert.ok(fs.existsSync(abs), `缺少音频文件：${label} → ${file}`);
            if (checked.has(abs)) continue;
            checked.add(abs);
            const buf = fs.readFileSync(abs);
            assert.ok(buf.length > minBytes, `音频过小：${file}`);
            const isMp3 = buf.subarray(0, 3).toString('ascii') === 'ID3' || buf[0] === 0xff;
            const isM4a = buf.subarray(4, 8).toString('ascii') === 'ftyp';
            assert.ok(isMp3 || isM4a, `音频格式无效：${file}`);
        }
    }

    // 发布版 en-words / en-sentences 提供男女双音色；缺音频年级运行时静默，题库保留。
    const wordManifest = JSON.parse(fs.readFileSync(path.join(audioRoot, 'en-words', 'manifest.json'), 'utf-8'));
    assert.ok(Object.keys(wordManifest.words).length > 0, 'en-words 应有音频条目');
    assert.ok(wordManifest.voices && wordManifest.voices.female, 'en-words 应有 female 声明');
    assert.ok(wordManifest.voices && wordManifest.voices.male, 'en-words 应有 male 声明');
    const catEntry = wordManifest.words['cat'];
    assert.ok(catEntry && catEntry.female && catEntry.male, 'en-words cat 应有 female / male');
    for (const rel of [catEntry.female, catEntry.male]) {
        const abs = path.join(audioRoot, 'en-words', rel);
        assert.ok(fs.existsSync(abs), 'en-words cat 录音缺失 ' + rel);
        assert.ok(fs.statSync(abs).size > 800, 'en-words cat 录音过小 ' + rel);
    }
    const actualWordKeys = new Set();
    for (let level = 1; level <= 10; level++) {
        readEn('words_L' + String(level).padStart(2, '0') + '.json').items.forEach(it => actualWordKeys.add(speechKey(it)));
    }
    const commonPoolFile = 'common_grade-pool.json';
    if (fs.existsSync(path.join(DATA, 'en', commonPoolFile))) {
        readEn(commonPoolFile).items.forEach(it => actualWordKeys.add(speechKey(it)));
    } else {
        readEn('common_L01.json').items.forEach(it => actualWordKeys.add(speechKey(it)));
    }
    assert.ok(actualWordKeys.size >= 700, '英语词库应保留');

    const sentManifest = JSON.parse(fs.readFileSync(path.join(audioRoot, 'en-sentences', 'manifest.json'), 'utf-8'));
    assert.ok(Object.keys(sentManifest.sentences).length > 0, 'en-sentences 应有音频条目');
    assert.ok(sentManifest.voices && sentManifest.voices.female, 'en-sentences 应有 female 声明');
    assert.ok(sentManifest.voices && sentManifest.voices.male, 'en-sentences 应有 male 声明');
    const helloEntry = sentManifest.sentences['hello'];
    assert.ok(helloEntry && helloEntry.female && helloEntry.male, 'en-sentences hello 应有 female / male');
    for (const rel of [helloEntry.female, helloEntry.male]) {
        const abs = path.join(audioRoot, 'en-sentences', rel);
        assert.ok(fs.existsSync(abs), 'en-sentences hello 录音缺失 ' + rel);
        assert.ok(fs.statSync(abs).size > 800, 'en-sentences hello 录音过小 ' + rel);
    }
    const actualSentenceKeys = new Set();
    for (let level = 1; level <= 10; level++) {
        readEn('sentences_L' + String(level).padStart(2, '0') + '.json').items.forEach(it => actualSentenceKeys.add(speechKey(it)));
    }
    assert.ok(actualSentenceKeys.size > 0, '英语口语题库应保留');

    const audioSource = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf-8');
    // 源码检查：应保留本地音频映射与推断逻辑
    assert.ok(audioSource.includes('inferDirKeys'));
    assert.ok(audioSource.includes('findLocalAudio'));
    assert.ok(audioSource.includes("source: 'local-audio'"));
    assert.ok(audioSource.includes('speakWithTTS'), '缺本地音频时应回退浏览器语音合成');
    assert.ok(audioSource.includes('缺少本地音频，回退语音合成'), '缺音频时应回退语音合成');
    const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf-8');
    assert.ok(gameSource.includes("topicId === 'en-words' || topicId === 'en-common'"));
    assert.ok(gameSource.includes("const sentenceSpeech = topicId === 'en-sentences'"));
    const utilsSource = fs.readFileSync(path.join(ROOT, 'js', 'utils-game.js'), 'utf-8');
    assert.ok(utilsSource.includes("? chars.join(' ') : chars.join('')"));
    const viteSource = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf-8');
    // 发音目录整体随构建复制；目标目录必须取实际 outDir（否则 --outDir 时音频/图标会漏拷）
    assert.ok(viteSource.includes('AUDIO_DIR'));
    assert.ok(viteSource.includes('config.build.outDir'));
    assert.ok(viteSource.includes("path.join(outDir, 'assets', 'audio')"));
    assert.ok(viteSource.includes("path.join(outDir, 'data')"));
    assert.ok(viteSource.includes("path.join(outDir, 'assets', 'twemoji')"));
});

test('动态泡泡：竖屏垂直、横屏水平，且皮肤动画不能覆盖上升方向', () => {
    const spawnSource = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf-8');
    const verticalFn = spawnSource.slice(spawnSource.indexOf('function isVerticalFlow'), spawnSource.indexOf('exports.isVerticalFlow'));
    assert.ok(verticalFn.includes("App.get('layout').isPortrait(window);"));
    assert.ok(!verticalFn.includes('vh >= 400'));
    assert.ok(spawnSource.includes("flying.classList.add('flow-up')"));
    assert.ok(spawnSource.includes('fitFlyingEnglishLabel(flying)'));
    assert.ok(spawnSource.includes('centerVerticalFlying(flying, laneY)'));
    assert.ok(spawnSource.includes('function topSafePx()'));
    assert.ok(spawnSource.includes('function bottomSafePx()'));
    assert.ok(gameSourceIncludesResume());
    function gameSourceIncludesResume() {
        return fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf-8')
            .includes('spawn.resumeAfterOrientationChange?.()');
    }
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    assert.match(css, /\.flying-item\.flow-up\.creature-swim[\s\S]*?animation-name:\s*flyUp/);
});

function createFighterHarness({ verdict, targetText = 'B', withNearbyTarget = false } = {}) {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'fighter.js'), 'utf-8');
    let fighterApi = null;
    let fighterFactory = null;
    const actions = createGameActions();
    const app = {
        register(name, factory) {
            if (name !== 'fighter') return;
            fighterApi = {};
            fighterFactory = factory;
        },
        get(name) {
            if (name === 'utils') return { $: id => id === 'game-screen' ? gameScreen : null };
            if (name === 'state') return state;
            if (name === 'audio') return { playSound() {} };
            if (name === 'config') return { SPEED_MAP: { 3: 10 } };
            if (name === 'modes') return {
                VERDICT: { WRONG: 'wrong' },
                displayTextFor: item => item.text,
                judgeText: text => String(text == null ? '' : text)
            };
            if (name === 'gameActions') return actions;
            if (name === 'flyingRegistry') return { list: () => bubbles };
            if (name === 'game') return game;
            return null;
        }
    };
    const state = {
        all: () => ({ flyingElements: bubbles }),
        get(key) {
            const values = {
                fighterMode: true,
                gameActive: true,
                paused: false,
                speedLevel: 3,
                currentMode: 'find',
                currentTarget: { text: targetText }
            };
            return values[key];
        }
    };
    const game = {
        hits: [],
        handleFlyingClick(el) {
            this.hits.push(el);
            return typeof verdict === 'function' ? verdict(el) : verdict;
        }
    };
    bindGameActions(actions, game, ['handleFlyingClick']);
    const gameScreen = { appendChild(node) { node.parentNode = gameScreen; } };
    const frames = [];
    const timeouts = [];
    const document = {
        createElement(tag) {
            assert.equal(tag, 'div');
            return {
                className: '',
                style: {},
                isConnected: true,
                remove() { this.isConnected = false; },
                getBoundingClientRect() { return { left: 100, top: 100, width: 10, height: 30 }; }
            };
        }
    };
    function bubble(text, rect) {
        const classes = new Set();
        return {
            dataset: { itemText: text },
            _itemData: { text },
            style: {},
            isConnected: true,
            animateCalls: 0,
            animations: [],
            classes,
            classList: {
                contains: name => classes.has(name),
                add: name => classes.add(name),
                remove: name => classes.delete(name)
            },
            getBoundingClientRect: () => rect,
            querySelector: () => null,
            animate(keyframes, options) {
                this.animateCalls += 1;
                const animation = { keyframes, options, onfinish: null };
                this.animations.push(animation);
                return animation;
            },
            remove() { this.isConnected = false; }
        };
    }
    const wrong = bubble('A', { left: 80, right: 120, top: 80, bottom: 130, width: 40, height: 50 });
    const answer = bubble('B', withNearbyTarget
        ? { left: 116, right: 156, top: 80, bottom: 130, width: 40, height: 50 }
        : { left: 300, right: 340, top: 80, bottom: 130, width: 40, height: 50 });
    const bubbles = [wrong, answer];
    const context = {
        App: app,
        document,
        requestAnimationFrame: fn => { frames.push(fn); return frames.length; },
        setTimeout: fn => { timeouts.push(fn); return timeouts.length; },
        console
    };
    new Function(...Object.keys(context), source)(...Object.values(context));
    fighterFactory(fighterApi, app);
    return {
        fighterApi,
        game,
        wrong,
        answer,
        bubbles,
        fireAndFrame() {
            fighterApi.onFire();
            assert.equal(frames.length, 1);
            frames.shift()(0);
        }
    };
}

test('fighter collision must hit the actual nearest bubble and respect ignored verdicts', () => {
    const nearest = createFighterHarness({
        verdict: { outcome: 'wrong' },
        withNearbyTarget: true
    });
    nearest.fireAndFrame();
    assert.deepEqual(nearest.game.hits, [nearest.wrong], 'must not replace the actual collision with the answer text');
    assert.equal(nearest.wrong.animateCalls, 1, 'a clear wrong verdict may play the drop animation');
    assert.equal(nearest.answer.animateCalls, 1, 'the correct target may receive a hint animation');
    const fighterKeyframes = [...nearest.wrong.animations, ...nearest.answer.animations]
        .flatMap(animation => animation.keyframes);
    assert.ok(fighterKeyframes.every(frame => !('transform' in frame)),
        'fighter feedback must use independent translate/scale properties instead of replacing flight transform');
    nearest.wrong.animations[0].onfinish();
    assert.equal(nearest.wrong.isConnected, false);
    assert.equal(nearest.bubbles.includes(nearest.wrong), false,
        'finished drop must remove the hit bubble from runtime state');
    assert.equal(nearest.answer.isConnected, true);
    assert.equal(nearest.bubbles.includes(nearest.answer), true);

    const ignored = createFighterHarness({ verdict: { outcome: 'ignore' } });
    ignored.fireAndFrame();
    assert.deepEqual(ignored.game.hits, [ignored.wrong]);
    assert.equal(ignored.wrong.animateCalls, 0, 'ignored or locked clicks must not be force-removed by fighter');
    assert.equal(ignored.wrong.classes.has('already-clicked'), false);

    const locked = createFighterHarness({ verdict: undefined });
    locked.fireAndFrame();
    assert.equal(locked.wrong.animateCalls, 0, 'a locked game handler must not cause fighter-side removal');
    assert.equal(locked.wrong.classes.has('already-clicked'), false);
});

test('fighter hint styles must not replace the bubble flight animation', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    const hintRule = css.match(/\.fighter-hint-target\s*\{([^}]*)\}/);
    assert.ok(hintRule, 'fighter hint class should exist');
    assert.doesNotMatch(hintRule[1], /(?:^|;)\s*animation\s*:/,
        'hint class must not replace the bubble flight animation');
    assert.doesNotMatch(css, /@keyframes fighterHintPulse\s*\{/,
        'old transform-based hint keyframes must not come back');
});

test('英文口语三种呈现方式共用字号；中文泡泡汉字与拼音同行；成批出生分车道', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    const renderSource = fs.readFileSync(path.join(ROOT, 'js', 'render.js'), 'utf-8');
    const spawnSource = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf-8');
    const staticSource = fs.readFileSync(path.join(ROOT, 'js', 'static-layout.js'), 'utf-8');
    // 动态 / 静态点击 / 静态拖拽 / 槽位共用同一个字号基线
    assert.match(css, /--word-token-font:\s*clamp\(/);
    assert.match(css, /\.flying-label\.phrase-single-char\.phrase-word-en[\s\S]*?--phrase-token-font:\s*var\(--word-token-font\)/);
    assert.match(css, /#static-layer\.order-en \.static-token:not\(\.in-slot\)[\s\S]*?var\(--word-token-font\)/);
    assert.ok(staticSource.includes("_layer.classList.toggle('order-en', english)"));
    // 中文词泡泡：汉字与拼音都在同一标签里（单行紧凑），不再按 <ruby> 竖着摞
    assert.ok(renderSource.includes('exports.makeBubbleRuby'));
    assert.match(renderSource, /bubble-ruby-char[\s\S]*?bubble-ruby-pinyin-item/);
    assert.ok(!renderSource.includes('return exports.makeRuby(displayText || item.text, item.pinyin)'));
    // 同一批补发先分好互不相同的车道，避免多个泡泡从同一位置叠出来
    assert.match(spawnSource, /function pickDistinctLaneYs\(/);
    assert.ok(spawnSource.includes('const batchLanes = pickDistinctLaneYs'));
    assert.ok(spawnSource.includes('englishBuild ? 12 : mathMode ? 0 : 55'));
    // 数学答案是紧凑小牌：字号不乘 bubble-text-scale，且标签 top 锚定飞行物，避免横屏叠在一条轨道
    assert.ok(spawnSource.includes('item && item._isMathChoice'));
    assert.ok(spawnSource.includes("clamp(1.5rem,5vh,2rem) * var(--font-scale,1)"));
});

test('横屏飞行轨道避开顶部 HUD；竖屏仍只避让拼句槽，泡泡按车道分散落点', () => {
    const spawnSource = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf-8');
    // 横屏字卡会与顶部按钮争抢同一垂直空间，必须按实际 HUD 下沿计算边界；
    // 竖屏泡泡自下而上移动，不能把左上角题面整条高度叠加到出生轨道。
    assert.match(spawnSource, /function topSafePx\(\)/);
    const topSafeBody = spawnSource.slice(spawnSource.indexOf('function topSafePx'), spawnSource.indexOf('exports.topSafePx = topSafePx'));
    assert.match(topSafeBody, /const topEls = \[utils\.\$\('phrase-slot-panel'\)\]/);
    assert.match(topSafeBody, /if \(!isVerticalFlow\(\)\)/,
        '仅横屏把顶部 HUD 纳入安全区');
    assert.match(topSafeBody, /document\.querySelector\('\.game-header'\)/);
    assert.match(topSafeBody, /utils\.\$\('target-display'\)/);
    assert.match(topSafeBody, /utils\.\$\('skip-target-btn'\)/);
    assert.match(topSafeBody, /Math\.max\(bottom, r\.bottom\)/,
        '同一区域取最低下沿，而不是累加多个悬浮控件高度');
    const clampBody = spawnSource.slice(spawnSource.indexOf('function clampFlyingWithinViewport'), spawnSource.indexOf('exports.clampFlyingWithinViewport'));
    assert.match(clampBody, /const topLimit = b\.sr\.top \+ topSafePx\(\) \+ TOP_MOTION_PAD;/,
        '横屏运行时夹取与初始轨道共用顶部 HUD 安全区');
    assert.match(spawnSource, /const edgeToEdge = !vertical;/,
        '所有横屏首尾车道都应使用真实顶部边界，而不是只对矮屏放开');
    // 落点由离散车道 + 最大最小间距决定，不能退回纯随机扎堆
    assert.ok(spawnSource.includes('function pickLaneY('));
    assert.match(spawnSource, /const bestY = pickLaneY\(MIN_Y, MAX_Y, visualH, vertical\)/);
    // 成批补发会预先分配不同车道，不再逐个随机撞同一条轨道
    assert.ok(spawnSource.includes('const batchLanes = pickDistinctLaneYs'));
    // 静态点选同样不能按展开题面把泡泡整体下压
    const staticSource = fs.readFileSync(path.join(ROOT, 'js', 'static-layout.js'), 'utf-8');
    assert.match(staticSource, /const transientHint = state\.get\('currentMode'\) === 'static-find'/);
    // 平板横屏也要用紧凑题面，避免展开态压出一条飞行轨道
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    assert.match(css, /@media \(orientation: landscape\) and \(max-height: 900px\)/);
});

test('游戏内切换：找一找有动态/静态，拼句保留点击/拖拽/动态，主页不重复', () => {
    // HUD 视图层已从 game.js 拆出；切换条声明与写偏好逻辑在 hud.js 中。
    const hudSource = fs.readFileSync(path.join(ROOT, 'js', 'hud.js'), 'utf-8');
    assert.match(hudSource, /const FIND_STYLES = \[[\s\S]*?id: 'dynamic'[\s\S]*?id: 'static'/);
    assert.ok(hudSource.includes('state.savePref(isOrder ? \'orderedStyle\' : \'playStyle\', opt.id)'));
    assert.ok(hudSource.includes('wrap.dataset.switchKind = isOrder ? \'order\' : \'find\''));
    const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf-8');
    assert.ok(gameSource.includes('hud?.configure({ restart: restartCurrentLevel })'), 'game 只注入重开回调，不持有切换条 DOM');
    assert.ok(!gameSource.includes('const ORDER_STYLES'), 'game 不应再声明 HUD 选项');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
    assert.ok(!html.includes('id="play-style-bar"'));
    assert.ok(!html.includes('class="play-style-btn'));
});

test('学数字：入口和 0–9 题卡使用可爱动物图标，不再用数字键帽', () => {
    const topic = manifest.languages.zh.topics.numbers;
    const level1 = topic.levels.find(lv => lv.level === 1);
    const data = JSON.parse(fs.readFileSync(path.join(DATA, level1.file), 'utf-8'));
    const animals = ['🐰', '🐱', '🐶', '🐼', '🐨', '🦊', '🐯', '🦁', '🐷', '🐸'];
    assert.equal(topic.icon, '🐼');
    assert.deepEqual(data.items.map(it => it.emoji), animals);
    assert.deepEqual(data.items.map(it => it.text), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.deepEqual(data.items.map(it => it.word), ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']);

    const visualSrc = fs.readFileSync(path.join(ROOT, 'js', 'visuals.js'), 'utf-8');
    for (const emoji of animals) {
        assert.ok(visualSrc.includes(`"${emoji}":`), `缺少本地素材映射：${emoji}`);
    }
});

test('英语「数字·星期·月份」入口先隐藏，不删除数据或玩法', () => {
    const topic = manifest.languages.en.topics.common;
    assert.ok(topic, 'en-common 主题保留');
    assert.equal(topic.id, 'en-common');
    assert.equal(topic.label, '数字·星期·月份');
    assert.equal(topic.hiddenInMenu, true);
    assert.ok(topic.levels.length > 0, '题库数据保留');
    assert.ok(topic.totalItems > 0, '题目数量保留');
});

test('词汇量已扩大；成语改为儿童精选而非完整成语库', () => {
    assert.ok(manifest.languages.zh.topics.chars.totalItems >= 3000, 'chars >=3000');
    assert.ok(manifest.languages.zh.topics.words.totalItems >= 1000, 'words >=1000');
    // 成语不再“越多越好”：从 465 个偏僻完整成语库改为小学/初中以下儿童精选。
    assert.ok(manifest.languages.zh.topics.idioms.totalItems >= 40, 'kid idioms >=40');
    assert.equal(manifest.languages.zh.topics.idioms.totalLevels, 10, 'kid idioms 按幼儿园→初三分级');
    assert.ok(manifest.languages.zh.topics.idioms.totalItems <= 100, 'kid idioms not full dictionary');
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
function loadProgress(initialStore = {}) {
    const store = { ...initialStore };
    const listeners = {};
    const reg = {};
    global.window = global;
    global.App = {
        register(n, f) { reg[n] = f; },
        get(n) { return reg['__inst_' + n]; }
    };
    // 事件名常量以 js/events.js 为唯一来源，测试直接复用真实模块，避免桩与实现漂移
    const events = {};
    new Function('App', fs.readFileSync(path.join(ROOT, 'js', 'events.js'), 'utf-8'))({
        register(n, f) { reg[n] = f; }
    });
    reg['events'](events, {});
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

test('progress: 初始化时清理没有题目快照的旧错题', () => {
    const valid = { id: 'valid', question: { text: '1+1=?' } };
    const legacy = { id: 'legacy', prompt: '2+2=?', answer: '4' };
    const corrupted = { id: 'corrupted', question: null };
    const initialStore = {
        funnytype_math_review: JSON.stringify([legacy, valid, corrupted])
    };
    const { exportsObj, stateData } = loadProgress(initialStore);

    exportsObj.init();

    assert.deepEqual(stateData.mathReview, [valid]);
    assert.equal(exportsObj.getMathReviewCount(), 1);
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

test('泡泡载体：不额外套圆圈 / 高光遮挡图像', () => {
    const visuals = loadVisuals();
    const html = visuals.renderCarrier('🍎');
    assert.ok(html.includes('class="carrier-img"'), '保留本地图像载体');
    assert.ok(html.includes('assets/twemoji/1f34e.svg'), '渲染对应 Twemoji 图像');
    assert.ok(!html.includes('<circle'), '不叠加圆圈');
    assert.ok(!html.includes('<ellipse'), '不叠加圆形高光');
    assert.ok(!html.includes('carrier-bubble'), '不渲染泡泡壳圆圈');
    assert.ok(!html.includes('<svg'), '图像不再包在额外 SVG 圆壳里');
});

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

test('可读性：首页 hover / 浅色卡片不会把文字变成低对比色', () => {
    const base = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const fairytale = fs.readFileSync(path.join(ROOT, 'style-fairytale.css'), 'utf8');

    // 基础返回按钮 hover 会把文字改白；后加载的 fairytale 层必须在浅色背景上改回深色。
    assert.match(base, /\.back-btn:hover\s*\{[\s\S]*?color:\s*#fff;/);
    const backHover = fairytale.match(/(?:^|\n)\.back-btn:hover\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.match(backHover, /color:\s*var\(--macaron-ink\)/);

    assert.match(fairytale, /\.topic-name\s*\{[\s\S]*?color:\s*var\(--macaron-ink\)/);

    // 首页全部浅色提示与彩色主按钮，在 hover 时也保持可读，不用 brightness 继续提亮。
    assert.match(fairytale, /\.subtitle\s*\{[\s\S]*?color:\s*var\(--macaron-ink\)/);
    assert.match(fairytale, /\.welcome-hint\s*\{[\s\S]*?color:\s*var\(--macaron-ink\);\s*opacity:\s*1/);
    assert.match(fairytale, /\.welcome-settings-btn\s*\{[\s\S]*?color:\s*var\(--macaron-ink\)/);
    const bigHover = fairytale.match(/\.big-btn:hover\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.ok(!bigHover.includes('brightness(1.03)'), 'hover 不应继续提亮浅色背景');
});

test('选择词语后：已填 / 已选方框浅色背景不使用浅色文字', () => {
    const fairytale = fs.readFileSync(path.join(ROOT, 'style-fairytale.css'), 'utf8');

    const correct = fairytale.match(/(?:^|\n)\.static-slot\.correct\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.match(correct, /color:\s*var\(--macaron-ink\)/);
    assert.match(correct, /background:/i);
    assert.doesNotMatch(correct, /color:\s*(#fff|#ffffff|white)/i);

    for (const part of ['.static-token', '.token-text', '.token-pinyin', '.slot-order']) {
        const selector = `.static-slot.correct ${part}`;
        const block = fairytale.match(new RegExp(`(?:^|\\n|,)\\s*${selector.replaceAll('.', '\\.')}[^{]*\\{([\\s\\S]*?)\\}`))?.[1] || '';
        const grouped = fairytale.includes(`${selector},`) || fairytale.includes(`${selector}\n`) || fairytale.includes(`${selector} `);
        assert.ok(grouped || block, `${selector} 显式覆盖文字颜色`);
    }

    // 本规则位于 .filled 之后，且特异性更高；不能让后加载背景把白字重新露出来。
    assert.ok(fairytale.indexOf('.static-slot.correct {') > fairytale.indexOf('.static-slot.filled {'));
    assert.ok(fairytale.includes('.static-slot.correct .token-pinyin'));
    assert.ok(fairytale.includes('.static-slot.correct .token-text'));
    assert.ok(fairytale.includes('.static-slot.correct .slot-order'));

    const done = fairytale.match(/(?:^|\n)\.phrase-slot\.done\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.match(done, /color:\s*var\(--macaron-ink\)/);
    assert.doesNotMatch(done, /color:\s*(#fff|#ffffff|white)/i);
    assert.ok(fairytale.includes('.phrase-slot.done .slot-pinyin'));
});

test('首页 / 学习内容：柔和马卡龙配色、清新图标与清晰焦点', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const ui = fs.readFileSync(path.join(ROOT, 'js/ui.js'), 'utf8');
    const fairytale = fs.readFileSync(path.join(ROOT, 'style-fairytale.css'), 'utf8');
    const tokens = fs.readFileSync(path.join(ROOT, 'tokens.css'), 'utf8');

    for (const icon of ['📘', '📖', '🔢', '🏠', '⚙️']) assert.ok(html.includes(icon), `保留清新图标 ${icon}`);
    for (const oldIcon of ['🔤', '🏮', '🧮']) {
        assert.ok(!html.includes(oldIcon), `替换旧图标 ${oldIcon}`);
        assert.ok(!ui.includes(oldIcon), `菜单不再使用旧图标 ${oldIcon}`);
    }
    assert.ok(ui.includes('📘 Choose a Topic'));
    assert.ok(ui.includes('🔢 选择数学关卡'));
    assert.ok(ui.includes('📚 选择学习内容'));

    for (const token of ['--macaron-pink', '--macaron-peach', '--macaron-cream', '--macaron-mint', '--macaron-sky', '--macaron-lavender']) {
        assert.ok(tokens.includes(token), `tokens.css 定义马卡龙色 ${token}`);
    }
    const blocks = Object.fromEntries(['english-btn', 'chinese-btn', 'math-btn', 'big-btn', 'welcome-settings-btn', 'settings-float-btn', 'back-btn', 'topic-card'].map(selector => [
        selector,
        fairytale.match(new RegExp(`(?:^|\\n)\\.${selector}\\s*\\{([\\s\\S]*?)\\}`))?.[1] || ''
    ]));
    assert.match(blocks['english-btn'], /var\(--macaron-sky\)/i);
    assert.match(tokens, /--macaron-sky:\s*#DCEFFF/i);
    assert.doesNotMatch(blocks['english-btn'], /#1D4ED8|#4338CA|#0F766E/i);
    assert.doesNotMatch(blocks['chinese-btn'], /#BE3B62|#B84A2E|#956000/i);
    assert.doesNotMatch(blocks['math-btn'], /#6745C7|#2F68C8|#047C96|#8B8CFF|#4FC3F7/i);
    assert.match(blocks['big-btn'], /background:/);
    assert.match(blocks['big-btn'], /var\(--macaron-mint\)|var\(--macaron-sky\)|var\(--macaron-lavender\)/i);
    for (const selector of ['big-btn', 'back-btn', 'welcome-settings-btn', 'settings-float-btn', 'settings-btn', 'topic-card']) {
        assert.ok(fairytale.includes(`.${selector}:focus-visible`), `${selector} focus-visible`);
    }
});

test('学近反义词：中文学反义词 / 学同义词合并，近/反义词切换不删题库', () => {
    const zh = manifest.languages.zh.topics;
    assert.equal(zh.antonyms.label, '学近反义词');
    assert.equal(zh.antonyms.id, 'zh-antonyms');
    assert.equal(zh.antonyms.hiddenInMenu, undefined);
    assert.equal(zh.synonyms.label, '学同义词');
    assert.equal(zh.synonyms.id, 'zh-synonyms');
    assert.equal(zh.synonyms.hiddenInMenu, true, '只隐藏重复菜单，不删除同义词题库');
    assert.ok(zh.synonyms.levels.length > 0);
    assert.ok(zh.antonyms.levels.length > 0);

    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const topicPlanSource = fs.readFileSync(path.join(ROOT, 'src', 'app', 'game', 'topic-plan.ts'), 'utf8');
    assert.ok(html.includes('id="pair-relation-switch"'));
    assert.ok(html.includes('data-pair-relation="synonym"'));
    assert.ok(html.includes('data-pair-relation="antonym"'));
    assert.ok(html.includes('近义词') && html.includes('反义词'));
    assert.ok(topicPlanSource.includes("pairRelation === 'synonym' ? 'synonyms' : 'antonyms'"), '由 pairRelation 分支显式选择题库');
});

test('学习卡片：去掉级数 / 年级范围提示，只显示图标和主题名', () => {
    const uiSource = fs.readFileSync(path.join(ROOT, 'js', 'ui.js'), 'utf8');
    assert.ok(!uiSource.includes('class="topic-level"'), '不再生成 topic-level 徽标');
    assert.ok(!uiSource.includes('levelBadge'), '不再计算卡片级数范围');
    assert.ok(!uiSource.includes('topic.badge'), '不再渲染自定义卡片徽标');
    assert.ok(uiSource.includes('<span class="topic-icon">${visuals.renderCarrier(topic.icon)}</span><span class="topic-name">${topic.name}</span>'), '卡片只显示图标和主题名，图标走 twemoji svg 渲染');
});

test('Find 动态/静态：删除冗长「听一听，找到」，保留题目并加大题面字号', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const gameSource = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
    const fairytale = fs.readFileSync(path.join(ROOT, 'style-fairytale.css'), 'utf8');

    assert.ok(!html.includes('🔍 听一听，找到：'), '初始标题不残留');
    assert.ok(!html.includes('听一听，找到：'), '页面不残留「听一听，找到」');
    assert.ok(!gameSource.includes("find: '🔍 听一听，找到：'"), 'find 不再写入冗长说明');
    assert.ok(!gameSource.includes("'static-find': '🫧 静态点选 · 找到：'"), 'static-find 不再写入冗长说明');
    assert.ok(gameSource.includes("const hideFindPrompt = presentationValue('hideLabel', !!modes.isPlayVariant?.(mode));"));
    const modesSource = fs.readFileSync(path.join(ROOT, 'js', 'modes.js'), 'utf8');
    assert.ok(modesSource.includes("MODES.find = {") && modesSource.includes('presentation: { hideLabel: true }'),
        'find 声明隐藏冗长标签');
    const staticModesSource = fs.readFileSync(path.join(ROOT, 'js', 'modes-static.js'), 'utf8');
    assert.ok(staticModesSource.includes("MODES['static-find']") && staticModesSource.includes('presentation: { hideLabel: true'),
        'static-find 声明隐藏冗长标签');
    assert.ok(gameSource.includes("labelEl.style.display = hideFindPrompt ? 'none' : '';"));
    assert.ok(html.includes('id="target-text" class="target-text"'), '题目本身保留');

    const targetBlock = fairytale.match(/#game-screen \.target-text\s*\{([\s\S]*?)\}/)?.[1] || '';
    assert.ok(targetBlock.includes('clamp(1.55rem, 4.2vmin, 2.35rem)'), '题目字号已加大');
    assert.ok(!targetBlock.includes('clamp(1.3rem, 3.4vmin, 1.9rem)'), '不再使用旧的较小字号');
});

test('可读性：文字不使用黄色，浅底文字不跟随深色皮肤的浅色 --ink', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    // --sun / --sun-deep 只做装饰与描边，不能当文字色（浅黄在白底上几乎看不清）
    assert.ok(!/color:\s*var\(--sun/.test(css), '不要用 --sun / --sun-deep 作为文字颜色');
    const yellowText = css.match(/(^|[;{\s])color:\s*#(?:FFC107|FFD166|F2B52F|FFE28A|FFC24B|FFD700|FFF3D6)\b/gi) || [];
    assert.deepEqual(yellowText, [], '不要使用黄色文字');
    // 黄色描边/投影会让白字看起来发黄，同样要排除
    assert.ok(!/text-shadow:[^;]*#(?:FFD166|FFD86B|FFD36E)/i.test(css), '不要用黄色做文字投影');
    // 深色皮肤会把 --ink 改成近白色；浅底元素必须用固定的深色
    assert.ok(css.includes('--ink-on-light'), '需要 --ink-on-light 变量');
    assert.ok(css.includes('color: var(--ink-on-light)'), '浅底文字应使用 --ink-on-light');
    assert.ok(/\.end-stars\s*\{[^}]*color:\s*var\(--gold-ink\)/.test(css), '星级使用深琥珀而非浅黄');
    // 游戏内的白底开关也必须用固定深色，否则深色皮肤下白字白底
    assert.ok(/\.mode-speed-bar \.btn\s*\{[^}]*color:\s*var\(--ink-on-light\)/.test(css), '底部开关文字不跟随皮肤 --ink');
});

test('可读性：HUD 描边固定、题面框按皮肤色相压深、星星不用浅金 emoji', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
    // HUD（顶栏胶囊 / 底栏开关）不能用白边或皮肤 --accent 做边框：
    // snow / sky / underwater 的 --accent 本身就是浅色，压在浅背景上边框等于消失。
    assert.ok(css.includes('--hud-ring'), '需要 --hud-ring 变量');
    for (const sel of ['.score-display', '.coin-display', '.settings-btn']) {
        const re = new RegExp(sel.replace('.', '\\.') + '\\s*\\{[^}]*border:[^;]*var\\(--hud-ring\\)');
        assert.ok(re.test(css), `${sel} 应使用固定 --hud-ring 描边`);
    }
    // 底栏开关复合 .hud-pill：描边来自 .hud-pill 的 border（不能改回白边），且 HTML 确实挂了该类
    assert.ok(/\.hud-pill\s*\{[^}]*border:\s*[^;]*var\(--hud-ring\)/.test(css), '底部开关要用 --hud-ring 描边，不能用白边');
    assert.ok(/id="mode-speed-bar"[\s\S]*?class="btn hud-pill"/.test(html), '底部开关应复合 hud-pill（提供 --hud-ring 描边）');
    assert.ok(!/\.skin-[a-z]+ \.score-display[^{]*\{[^}]*border-color:\s*var\(--accent\)/.test(css), '顶部分数胶囊不再跟随皮肤 --accent 描边');

    // 题面框：白字必须压在压深后的底色上（相对颜色语法按皮肤色相降亮度）
    assert.ok(/\.target-box\s*\{[^}]*hsl\(from var\(--accent\)/s.test(css), '题面框应按 --accent 色相压深，保证白字可读');
    assert.ok(!/\.target-display\.hint-hidden \.target-box\s*\{[^}]*background:\s*linear-gradient/.test(css), '提示淡出时不要写死背景色（会顶掉皮肤主题色）');

    // 顶栏星星：emoji ⭐ 是浅金色，白底上读不出；改用可上色的 ★
    assert.ok(/\.score-star\s*\{[^}]*color:\s*var\(--gold-ink\)/.test(css), '顶栏星星使用 --gold-ink 上色');
    assert.ok(/class="score-star"[^>]*>★</.test(html), '顶栏星星应使用 ★ 字符并带 score-star 类');
});

test('拼一拼：左上角不再显示重复的 0/1 进度计数', () => {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'utils-game.js'), 'utf-8');
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');

    assert.ok(!source.includes("className = 'phrase-counter'"), '不再插入 .phrase-counter');
    assert.ok(!source.includes('⭐ ${next}/${chars.length}'), '不再渲染 ⭐ next/total 文本');
    assert.ok(!/\.phrase-counter\b/.test(css), '不再保留 .phrase-counter 样式');

    assert.ok(source.includes('class="phrase-slot ${cls}"'), '保留每个槽位的完成/当前/待填状态');
    assert.ok(source.includes("className = 'build-replay-btn'"), '保留独立重听按钮');
});

test('静态拼句：题面上方不再重复「拖一拖 / 点一点」说明句', () => {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf-8');

    assert.ok(!source.includes('拖一拖，排一排'), '不再显示「拖一拖，排一排」');
    assert.ok(!source.includes('点一点，拼一拼'), '不再显示「点一点，拼一拼」');
    const modesSource = fs.readFileSync(path.join(ROOT, 'js', 'modes-static.js'), 'utf8');
    const orderMode = modesSource.slice(modesSource.indexOf("MODES['static-order']"), modesSource.indexOf('MODES.dialogue'));
    assert.ok(/presentation:\s*\{[^}]*label:\s*''/.test(orderMode), 'static-order 通过能力声明将题面标签置空');
});
