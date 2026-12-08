#!/usr/bin/env node
/**
 * 把「幼儿园 → 初三」10 个年级统一写入 manifest。
 *
 * 两类数据：
 * 1) 累计词池（sliceTo）：先把全部条目按难度排好，写一份 *_grade-pool.json，
 *    每个年级只取「从最简单累计到该年级」的前缀。适用于词语、汉字、成语、古诗等。
 * 2) 独立分级文件：每个年级一份内容，互不重复。适用于英语单词/句子/复合词、中英文拼词语。
 *
 * 另外，字母 / 拼音 / 数字这类「技能阶梯」保留原有分段（小写/大写、声母/韵母、数域），
 * 但每段都补上年级标签，让界面能显示「幼儿园 → 二年级」之类的范围。
 *
 * 设计原则：
 * - 不删除原始 data/*_L*.json（除英语分级文件会按新内容覆盖）；
 * - 可重复执行，结果稳定；
 * - 缺少年级判断依据时按「字级 + 长度 + 词频顺序」排序，不循环填充。
 */
const fs = require('fs');
const path = require('path');

let pinyinFn = null;
try { pinyinFn = require('pinyin-pro').pinyin; } catch (e) { pinyinFn = null; }

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(ROOT, 'scripts', 'sources');
const MANIFEST = path.join(DATA, 'manifest.json');

const GRADES = ['幼儿园', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三'];
const GRADE_KEYS = ['K', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'];

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n'); }
const PY_SYLLABLE_REPLACEMENTS = [
    ['hǎo hào xué xí', 'hǎo hǎo xué xí'], // 好好学习
    ['shí hòu', 'shí hou'],                 // 时候
    ['gào sù', 'gào su'],                   // 告诉
    ['yuè liàng', 'yuè liang'],             // 月亮
    ['rèn zhēn dì', 'rèn zhēn de'],         // 认真地
    ['ān jìng dì', 'ān jìng de'],          // 安静地
    ['nài xīn dì', 'nài xīn de']            // 耐心地
];
function py(text) {
    const s = String(text == null ? '' : text).trim();
    if (!pinyinFn) return '';
    let out = String(pinyinFn(s, { toneType: 'symbol' })).trim();
    for (const [from, to] of PY_SYLLABLE_REPLACEMENTS) out = out.replace(from, to);
    return out;
}
function byGradeKey(key) {
    const k = String(key || '').trim();
    let i = GRADE_KEYS.indexOf(k.toUpperCase());
    if (i < 0) i = GRADES.indexOf(k);
    if (i < 0) throw new Error(`未知年级: ${key}`);
    return i;
}
function parseTsv(name) {
    const file = path.join(SRC, name);
    if (!fs.existsSync(file)) throw new Error(`缺少词表: ${name}`);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const rows = [];
    let header = null;
    for (const raw of lines) {
        if (!raw.trim() || raw.startsWith('#')) continue;
        const cols = raw.split('\t').map(s => s.trim());
        if (!header) { header = cols; continue; }
        const o = {};
        header.forEach((h, i) => { o[h] = cols[i] || ''; });
        rows.push(o);
    }
    return rows;
}
function optionalTsv(name) {
    return fs.existsSync(path.join(SRC, name)) ? parseTsv(name) : [];
}
function listLevelFiles(lang, key) {
    const dir = path.join(DATA, lang);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter(f => new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_L\\d+\\.json$`).test(f))
        .sort();
}
function readMerged(lang, key) {
    const seen = new Set();
    const items = [];
    let sample = null;
    for (const f of listLevelFiles(lang, key)) {
        const d = readJson(path.join(DATA, lang, f));
        if (!sample) sample = d;
        for (const it of d.items || []) {
            const k = String(it.text || it.title || `${it.left || ''}|${it.right || ''}`);
            if (!k || seen.has(k)) continue;
            seen.add(k);
            items.push(it);
        }
    }
    return { items, sample };
}
function topicOf(manifest, lang, key) {
    const t = manifest.languages?.[lang]?.topics?.[key];
    if (!t) throw new Error(`manifest 缺少主题 ${lang}/${key}`);
    return t;
}
function metaOf(sample, fallback) {
    const out = {};
    for (const f of ['playMode', 'mode', 'pairMode', 'pairType', 'caseMode']) {
        if (sample && sample[f] != null) out[f] = sample[f];
        else if (fallback && fallback[f] != null) out[f] = fallback[f];
    }
    return out;
}
function sanitizeWordPairItems(items) {
    const byLeft = new Map();
    const byRight = new Map();
    for (const it of items) {
        if (!byLeft.has(it.left)) byLeft.set(it.left, new Set());
        byLeft.get(it.left).add(it.right);
        if (!byRight.has(it.right)) byRight.set(it.right, new Set());
        byRight.get(it.right).add(it.left);
    }
    return items.map(it => {
        const okRight = new Set(byLeft.get(it.left) || []);
        const okLeft = new Set(byRight.get(it.right) || []);
        return {
            ...it,
            blockedRight: (it.blockedRight || []).filter(z => z !== it.right && okRight.has(z)),
            blockedLeft: (it.blockedLeft || []).filter(z => z !== it.left && okLeft.has(z))
        };
    });
}
function sanitizeWordPairFiles(lang, key) {
    const files = listLevelFiles(lang, key);
    if (!files.length) return;
    const all = [];
    for (const f of files) all.push(...(readJson(path.join(DATA, lang, f)).items || []));
    const clean = sanitizeWordPairItems(all);
    let at = 0;
    for (const f of files) {
        const file = path.join(DATA, lang, f);
        const d = readJson(file);
        const n = (d.items || []).length;
        d.items = clean.slice(at, at + n);
        at += n;
        writeJson(file, d);
    }
}
function cleanOldLevelFiles(lang, key, keepMax) {
    for (const f of listLevelFiles(lang, key)) {
        const m = f.match(/_L(\d+)\.json$/);
        if (!m) continue;
        if (Number(m[1]) > keepMax) fs.unlinkSync(path.join(DATA, lang, f));
    }
}

/* ---------------- 难度参考 ---------------- */
let _charLevel = null;
function charLevel() {
    if (_charLevel) return _charLevel;
    _charLevel = new Map();
    for (const f of listLevelFiles('zh', 'chars')) {
        const d = readJson(path.join(DATA, 'zh', f));
        for (const it of d.items || []) {
            const c = String(it.text || '');
            if (c && !_charLevel.has(c)) _charLevel.set(c, _charLevel.size + 1);
        }
    }
    return _charLevel;
}
function maxCharLevel(text) {
    let m = 0;
    for (const ch of String(text || '')) {
        if (!/[\u4e00-\u9fa5]/.test(ch)) continue;
        const l = charLevel().get(ch);
        m = Math.max(m, l == null ? 9999 : l);
    }
    return m;
}
function itemText(it) { return String(it.text || it.title || it.left || ''); }
function itemKey(it) {
    return String(it.text || it.title || `${it.left || ''}|${it.right || ''}`);
}
function cmpKey(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] == null ? 0 : a[i];
        const y = b[i] == null ? 0 : b[i];
        if (x !== y) return x - y;
    }
    return 0;
}
function cumulativeCount(n, g) {
    if (g === GRADES.length) return n;
    const floor = Math.min(12, n);
    return Math.min(n, Math.max(floor, Math.round(n * (0.35 + 0.072 * (g - 1)))));
}
function normalizeCounts(counts, n) {
    const out = counts.slice(0, GRADES.length).map(c => Math.min(n, Math.max(1, Math.round(c))));
    while (out.length < GRADES.length) out.push(n);
    out[out.length - 1] = n;
    for (let i = 1; i < out.length; i++) if (out[i] < out[i - 1]) out[i] = out[i - 1];
    return out;
}

/* ---------------- 累计词池 ---------------- */
function writeCumulative(manifest, { lang, key, items, counts, label, playType, sample, anchors = GRADES }) {
    const topic = topicOf(manifest, lang, key);
    const n = items.length;
    if (!n) throw new Error(`${lang}/${key} 合并后为空`);
    const file = `${lang}/${key}_grade-pool.json`;
    writeJson(path.join(DATA, file), {
        schema: 'v1',
        language: lang,
        topic: key,
        label: label || `${topic.label} · 年级词池`,
        playType: playType || topic.playType || 'word',
        ...metaOf(sample, topic),
        items
    });
    const finalCounts = normalizeCounts(counts, n);
    topic.id = `${lang}-${key}`;
    topic.totalItems = n;
    topic.totalLevels = GRADES.length;
    topic.levels = GRADES.map((grade, i) => ({
        level: i + 1,
        file,
        sliceTo: finalCounts[i],
        count: finalCounts[i],
        anchor: anchors[i],
        name: anchors[i],
        grade
    }));
}

/* ---------------- 独立分级文件 ---------------- */
function writeSeparate(manifest, { lang, key, gradeItems, labelPrefix, playType, extra = {} }) {
    const topic = topicOf(manifest, lang, key);
    const levels = [];
    let total = 0;
    for (let i = 0; i < GRADES.length; i++) {
        const items = gradeItems[i] || [];
        if (!items.length) throw new Error(`${lang}/${key} ${GRADES[i]} 为空`);
        const lv = i + 1;
        const fileName = `${key}_L${String(lv).padStart(2, '0')}.json`;
        const label = `${labelPrefix} · ${GRADES[i]}`;
        writeJson(path.join(DATA, lang, fileName), {
            schema: 'v1',
            language: lang,
            topic: key,
            level: lv,
            label,
            playType: playType || topic.playType || 'word',
            ...extra,
            items
        });
        levels.push({
            level: lv,
            file: `${lang}/${fileName}`,
            count: items.length,
            anchor: GRADES[i],
            name: GRADES[i],
            grade: GRADES[i]
        });
        total += items.length;
    }
    cleanOldLevelFiles(lang, key, GRADES.length);
    topic.id = `${lang}-${key}`;
    topic.totalItems = total;
    topic.totalLevels = GRADES.length;
    topic.levels = levels;
}

/* ---------------- 保留原分段，只补年级标签 ---------------- */
function tagNatural(manifest, { lang, key, grades, anchors, nameLabels, totalItems }) {
    const topic = topicOf(manifest, lang, key);
    const levels = topic.levels || [];
    if (levels.length !== grades.length) {
        throw new Error(`${lang}/${key} 级数 ${levels.length} 与年级标签 ${grades.length} 不一致`);
    }
    let sum = 0;
    levels.forEach((lv, i) => {
        const d = readJson(path.join(DATA, lv.file));
        const count = (d.items || []).length;
        lv.count = count;
        lv.grade = grades[i];
        lv.anchor = anchors[i];
        lv.name = nameLabels ? nameLabels[i] : anchors[i];
        sum += count;
    });
    topic.id = `${lang}-${key}`;
    topic.totalLevels = levels.length;
    topic.totalItems = totalItems == null ? sum : totalItems;
}

/* ---------------- 英语数字词 ---------------- */
const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ZH_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function enNumber(n) {
    if (n < 20) return EN_ONES[n];
    if (n === 100) return 'one hundred';
    const t = Math.floor(n / 10), o = n % 10;
    return EN_TENS[t] + (o ? '-' + EN_ONES[o] : '');
}
function zhNumber(n) {
    if (n < 10) return ZH_DIGITS[n];
    if (n === 10) return '十';
    if (n < 20) return '十' + ZH_DIGITS[n % 10];
    if (n === 100) return '一百';
    const t = Math.floor(n / 10), o = n % 10;
    return ZH_DIGITS[t] + '十' + (o ? ZH_DIGITS[o] : '');
}
function numberItem(n) {
    return { text: enNumber(n), zh: zhNumber(n), emoji: n <= 9 ? ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'][n] : '' };
}

/* ---------------- 主流程 ---------------- */
function main() {
    if (!fs.existsSync(MANIFEST)) throw new Error('缺少 data/manifest.json');
    const manifest = readJson(MANIFEST);

    // 清掉历史自动生成的“凑干扰项”黑名单：只保留确实能组成另一个词的干扰。
    sanitizeWordPairFiles('en', 'word-pairs');
    sanitizeWordPairFiles('zh', 'word-pairs');

    // ===== 1. 中文汉字：18 个原始字表 → 10 个年级累计池 =====
    {
        const { items, sample } = readMerged('zh', 'chars');
        const perFile = listLevelFiles('zh', 'chars').map(f => (readJson(path.join(DATA, 'zh', f)).items || []).length);
        const sum = arr => arr.reduce((a, b) => a + b, 0);
        const bounds = [
            perFile[0] || 0,
            sum(perFile.slice(0, 3)),
            sum(perFile.slice(0, 5)),
            sum(perFile.slice(0, 6)),
            sum(perFile.slice(0, 7)),
            sum(perFile.slice(0, 8)),
            sum(perFile.slice(0, 9)),
            sum(perFile.slice(0, 11)),
            sum(perFile.slice(0, 15)),
            items.length
        ];
        writeCumulative(manifest, {
            lang: 'zh', key: 'chars', items, counts: bounds,
            label: '学汉字 · 年级字表', playType: 'single', sample
        });
        console.log(`zh/chars: ${items.length} 字 → 切片 [${normalizeCounts(bounds, items.length).join(',')}]`);
    }

    // ===== 2. 中文词语：种子 200 → 具体名词 → 按字级/长度排序，并叠加人工年级词表 =====
    {
        const { items: raw, sample } = readMerged('zh', 'words');
        const items = raw.filter(it => Array.from(itemText(it)).length >= 2);
        const byText = new Map(items.map(it => [String(it.text), it]));
        const placed = new Set();
        const baseOrder = [];
        const push = it => {
            const k = String(it && it.text || '');
            if (!k || placed.has(k)) return;
            placed.add(k);
            baseOrder.push(it);
        };
        // 人工审核的幼儿园/一年级词表：保持前 200 条不随扩展变化。
        const seedFile = path.join(SRC, 'words_L01.tsv');
        if (fs.existsSync(seedFile)) {
            const lines = fs.readFileSync(seedFile, 'utf8').split(/\r?\n/);
            for (const line of lines) {
                if (!line.trim() || line.startsWith('#')) continue;
                const [text, pinyinText, meaning, emoji] = line.split('\t');
                if (!text || !text.trim()) continue;
                const word = text.trim();
                push(byText.get(word) || { text: word, pinyin: (pinyinText || '').trim() || py(word), meaning: (meaning || '').trim(), emoji: (emoji || '').trim() });
            }
        }
        // 可选：具体名词 keep 名单（文件不存在时跳过）
        const keepFile = path.join(SRC, 'kid-keep-words.txt');
        if (fs.existsSync(keepFile)) {
            for (const word of fs.readFileSync(keepFile, 'utf8').split(/\s+/).filter(Boolean)) push(byText.get(word));
        }
        const demoteFile = path.join(SRC, 'kid-word-demote.txt');
        const demote = new Set(fs.existsSync(demoteFile)
            ? fs.readFileSync(demoteFile, 'utf8').split(/\s+/).filter(Boolean) : []);
        const middle = items.filter(it => !placed.has(String(it.text)) && !demote.has(String(it.text)));
        middle.sort((a, b) => cmpKey(
            [maxCharLevel(itemText(a)), Array.from(itemText(a)).length, String(a.pinyin || '').split(/\s+/).length],
            [maxCharLevel(itemText(b)), Array.from(itemText(b)).length, String(b.pinyin || '').split(/\s+/).length]
        ));
        middle.forEach(push);
        for (const word of demote) push(byText.get(word));
        for (const it of items) push(it);

        // 原始 10 档切片只决定“自动词汇”的年级归属；人工年级词表追加到对应档位。
        const baseCounts = [200, 400, 560, 720, 880, 1040, 1180, 1320, 1430, baseOrder.length];
        const baseBuckets = GRADES.map((_, i) => baseOrder.slice(i ? baseCounts[i - 1] : 0, baseCounts[i]));
        const extraBuckets = GRADES.map(() => []);
        for (const r of optionalTsv('zh_words_graded.tsv')) {
            const text = String(r.text || '').trim();
            if (!text || placed.has(text)) continue;
            placed.add(text);
            extraBuckets[byGradeKey(r.grade)].push({
                text,
                pinyin: py(text),
                meaning: String(r.meaning || '').trim(),
                emoji: String(r.emoji || '').trim()
            });
        }
        const buckets = baseBuckets.map((b, i) => b.concat(extraBuckets[i]));
        const out = buckets.flat();
        const counts = [];
        let acc = 0;
        for (const b of buckets) { acc += b.length; counts.push(acc); }
        writeCumulative(manifest, {
            lang: 'zh', key: 'words', items: out, counts,
            label: '学词语 · 年级词库', playType: 'word', sample
        });
        console.log(`zh/words: ${out.length} 词 → 切片 [${normalizeCounts(counts, out.length).join(',')}]`);
    }

    // ===== 3. 中文成语：儿童启蒙白名单，keep 置顶，并追加人工年级成语 =====
    {
        const { items, sample } = readMerged('zh', 'idioms');
        const keep = ['一心一意', '三心二意', '五颜六色'];
        const demote = ['画蛇添足', '守株待兔', '井底之蛙', '亡羊补牢', '掩耳盗铃', '狐假虎威',
            '叶公好龙', '自相矛盾', '刻舟求剑', '杯弓蛇影', '对牛弹琴', '熟能生巧', '勤学苦练'];
        const by = new Map(items.map(it => [String(it.text), it]));
        const placed = new Set();
        const baseOrder = [];
        const push = it => { if (it && !placed.has(String(it.text))) { placed.add(String(it.text)); baseOrder.push(it); } };
        keep.forEach(k => push(by.get(k)));
        const demoteSet = new Set(demote);
        items.filter(it => !placed.has(String(it.text)) && !demoteSet.has(String(it.text)))
            .sort((a, b) => cmpKey(
                [maxCharLevel(itemText(a)), Array.from(itemText(a)).length],
                [maxCharLevel(itemText(b)), Array.from(itemText(b)).length]
            )).forEach(push);
        demote.forEach(k => push(by.get(k)));
        items.forEach(push);

        const baseCounts = [3, 6, 10, 14, 18, 23, 28, 33, 40, baseOrder.length];
        const baseBuckets = GRADES.map((_, i) => baseOrder.slice(i ? baseCounts[i - 1] : 0, baseCounts[i]));
        const extraBuckets = GRADES.map(() => []);
        for (const r of optionalTsv('zh_idioms_extra.tsv')) {
            const text = String(r.text || '').trim();
            if (!text || placed.has(text)) continue;
            placed.add(text);
            extraBuckets[byGradeKey(r.grade)].push({
                text,
                pinyin: String(r.pinyin || '').trim() || py(text),
                meaning: String(r.meaning || '').trim(),
                emoji: String(r.emoji || '').trim()
            });
        }
        const buckets = baseBuckets.map((b, i) => b.concat(extraBuckets[i]));
        const out = buckets.flat();
        const counts = [];
        let acc = 0;
        for (const b of buckets) { acc += b.length; counts.push(acc); }
        writeCumulative(manifest, {
            lang: 'zh', key: 'idioms', items: out, counts,
            label: '学成语 · 年级词库', playType: 'word', sample
        });
        console.log(`zh/idioms: ${out.length} 条 → 切片 [${normalizeCounts(counts, out.length).join(',')}]`);
    }

    // ===== 4. 中文古诗：keep 置顶 / demote 沉底 =====
    {
        const { items, sample } = readMerged('zh', 'poems');
        const keep = ['咏鹅', '静夜思', '春晓', '登鹳雀楼', '悯农', '池上', '画', '风'];
        const demote = ['江雪', '所见', '古朗月行（节选）', '村居'];
        const by = new Map(items.map(it => [String(it.title), it]));
        const placed = new Set();
        const out = [];
        const push = it => { if (it && !placed.has(String(it.title))) { placed.add(String(it.title)); out.push(it); } };
        keep.forEach(k => push(by.get(k)));
        const demoteSet = new Set(demote);
        items.filter(it => !placed.has(String(it.title)) && !demoteSet.has(String(it.title)))
            .sort((a, b) => cmpKey(
                [String(a.lines || a.text || '').length, String(a.title || '').length],
                [String(b.lines || b.text || '').length, String(b.title || '').length]
            )).forEach(push);
        demote.forEach(k => push(by.get(k)));
        items.forEach(push);
        const counts = [8, 10, 12, 13, 14, 15, 16, 17, 18, out.length];
        writeCumulative(manifest, {
            lang: 'zh', key: 'poems', items: out, counts,
            label: '学古诗 · 年级诗单', playType: 'phrase', sample
        });
        console.log(`zh/poems: ${out.length} 首 → 切片 [${normalizeCounts(counts, out.length).join(',')}]`);
    }

    // ===== 5. 反义词 / 同义词：按长度与字级排序，并追加人工年级词对 =====
    for (const key of ['antonyms', 'synonyms']) {
        const { items, sample } = readMerged('zh', key);
        const sorted = items.slice().sort((a, b) => cmpKey(
            [maxCharLevel(itemText(a)), String(a.left || '').length + String(a.right || '').length],
            [maxCharLevel(itemText(b)), String(b.left || '').length + String(b.right || '').length]
        ));
        const baseCounts = GRADES.map((_, i) => cumulativeCount(sorted.length, i + 1));
        const baseBuckets = GRADES.map((_, i) => sorted.slice(i ? baseCounts[i - 1] : 0, baseCounts[i]));
        const seen = new Set(sorted.map(it => `${it.left}|${it.right}`));
        const extraBuckets = GRADES.map(() => []);
        for (const r of optionalTsv('zh_pairs_extra.tsv')) {
            const kind = String(r.type || '').replace(/s$/, '');
            if (kind !== key.replace(/s$/, '')) continue;
            const left = String(r.left || '').trim();
            const right = String(r.right || '').trim();
            const k = `${left}|${right}`;
            if (!left || !right || left === right || seen.has(k)) continue;
            seen.add(k);
            extraBuckets[byGradeKey(r.grade)].push({
                left, right,
                leftPinyin: py(left), rightPinyin: py(right),
                emoji: String(r.emoji || '').trim()
            });
        }
        const buckets = baseBuckets.map((b, i) => b.concat(extraBuckets[i]));
        const out = buckets.flat();
        const counts = [];
        let acc = 0;
        for (const b of buckets) { acc += b.length; counts.push(acc); }
        writeCumulative(manifest, {
            lang: 'zh', key, items: out, counts,
            label: key === 'antonyms' ? '学反义词 · 年级词库' : '学同义词 · 年级词库',
            playType: 'pair', sample
        });
        console.log(`zh/${key}: ${out.length} 组 → 10 档`);
    }

    // ===== 6. 词句组合：按年级词表注入，高年级句子更长 =====
    {
        const rows = parseTsv('zh_phrases_graded.tsv').concat(optionalTsv('zh_phrases_extra.tsv'));
        const buckets = GRADES.map(() => []);
        const seen = new Set();
        for (const r of rows) {
            const text = String(r.text || '').trim();
            if (!text || seen.has(text)) continue;
            seen.add(text);
            buckets[byGradeKey(r.grade)].push({
                text,
                pinyin: py(text),
                meaning: String(r.meaning || '').trim(),
                emoji: String(r.emoji || '').trim()
            });
        }
        const items = buckets.flat();
        const counts = [];
        let acc = 0;
        for (const b of buckets) { acc += b.length; counts.push(acc); }
        writeCumulative(manifest, {
            lang: 'zh', key: 'phrases', items, counts,
            label: '词句组合 · 年级句单', playType: 'phrase',
            sample: { playMode: null }
        });
        console.log(`zh/phrases: ${items.length} 句 → 切片 [${normalizeCounts(counts, items.length).join(',')}]`);
    }

    // ===== 7. 英语单词：幼儿园-三年级沿用原四级；四-九年级用分级词表 =====
    {
        const old = listLevelFiles('en', 'words').slice(0, 4).map(f => (readJson(path.join(DATA, 'en', f)).items || []));
        const buckets = GRADES.map(() => []);
        old.forEach((items, i) => { buckets[i] = items; });
        const rows = parseTsv('en_words_g4_g9.tsv').concat(optionalTsv('en_words_extra.tsv'));
        const seen = new Set(buckets.flat().map(it => String(it.text).toLowerCase()));
        for (const r of rows) {
            const word = String(r.word || '').trim();
            if (!word || seen.has(word.toLowerCase())) continue;
            seen.add(word.toLowerCase());
            buckets[byGradeKey(r.grade)].push({
                text: word,
                zh: String(r.zh || '').trim(),
                emoji: String(r.emoji || '').trim()
            });
        }
        writeSeparate(manifest, {
            lang: 'en', key: 'words', gradeItems: buckets,
            labelPrefix: '学单词', playType: 'word'
        });
        console.log(`en/words: ${buckets.reduce((a, b) => a + b.length, 0)} 词 → 10 个年级文件`);
    }

    // ===== 8. 英语日常口语：每个年级独立成句，高年级句子更长 =====
    {
        const rows = parseTsv('en_sentences_graded.tsv').concat(optionalTsv('en_sentences_extra.tsv'));
        const buckets = GRADES.map(() => []);
        const seen = new Set();
        for (const r of rows) {
            const text = String(r.text || '').trim();
            if (!text || seen.has(text.toLowerCase())) continue;
            seen.add(text.toLowerCase());
            buckets[byGradeKey(r.grade)].push({
                text,
                zh: String(r.zh || '').trim(),
                emoji: String(r.emoji || '').trim()
            });
        }
        writeSeparate(manifest, {
            lang: 'en', key: 'sentences', gradeItems: buckets,
            labelPrefix: '日常口语', playType: 'sentence',
            extra: { playMode: 'static-order' }
        });
        console.log(`en/sentences: ${buckets.reduce((a, b) => a + b.length, 0)} 句 → 10 个年级文件`);
    }

    // ===== 9. 英语复合词：合并后按难度排序，再均分为 10 个年级 =====
    {
        const { items, sample } = readMerged('en', 'word-pairs');
        const sorted = items.slice().sort((a, b) => cmpKey(
            [Number(a.difficulty) || 2, String(a.text || '').length, String(a.left || '').length],
            [Number(b.difficulty) || 2, String(b.text || '').length, String(b.left || '').length]
        ));
        const per = Math.ceil(sorted.length / GRADES.length);
        const buckets = [];
        for (let i = 0; i < GRADES.length; i++) buckets.push(sorted.slice(i * per, (i + 1) * per));
        // 均分后可能末档为空或过少：把最后一档补到至少 10 条
        if (!buckets[GRADES.length - 1].length) buckets[GRADES.length - 1] = sorted.slice(-per);
        writeSeparate(manifest, {
            lang: 'en', key: 'word-pairs', gradeItems: buckets,
            labelPrefix: 'Word Combining', playType: 'word-pair'
        });
        console.log(`en/word-pairs: ${sorted.length} 条 → 10 个年级文件`);
    }

    // ===== 10. 英语常用词：原 36 条置顶（保留本地录音），再扩展数字/时间/天气/序数 =====
    {
        const base = readMerged('en', 'common').items;
        const byText = new Set(base.map(it => String(it.text).toLowerCase()));
        const extraByGrade = GRADES.map(() => []);
        const add = (grade, text, zh, emoji = '') => {
            if (!text || byText.has(String(text).toLowerCase())) return;
            byText.add(String(text).toLowerCase());
            extraByGrade[byGradeKey(grade)].push({ text, zh, emoji });
        };
        // 幼儿园：保留原 36 条（数字 0–12 + 星期 + 月份 + 时间单位）
        // 一年级：13–20 + 整十 + 100
        for (let n = 13; n <= 20; n++) add('G1', enNumber(n), zhNumber(n));
        for (let n = 30; n <= 100; n += 10) add('G1', enNumber(n), zhNumber(n));
        // 二年级：21–29 / 31–39
        for (let n = 21; n <= 29; n++) add('G2', enNumber(n), zhNumber(n));
        for (let n = 31; n <= 39; n++) add('G2', enNumber(n), zhNumber(n));
        // 三年级：41–49 / 51–59
        for (let n = 41; n <= 49; n++) add('G3', enNumber(n), zhNumber(n));
        for (let n = 51; n <= 59; n++) add('G3', enNumber(n), zhNumber(n));
        // 四年级：61–69 / 71–79
        for (let n = 61; n <= 69; n++) add('G4', enNumber(n), zhNumber(n));
        for (let n = 71; n <= 79; n++) add('G4', enNumber(n), zhNumber(n));
        // 五年级：81–89 / 91–99
        for (let n = 81; n <= 89; n++) add('G5', enNumber(n), zhNumber(n));
        for (let n = 91; n <= 99; n++) add('G5', enNumber(n), zhNumber(n));
        // 六年级：季节 / 天气
        [['season', '季节', '🍂'], ['spring', '春天', '🌱'], ['summer', '夏天', '🌞'], ['autumn', '秋天', '🍂'], ['winter', '冬天', '⛄'],
            ['weather', '天气', '🌦️'], ['sunny', '晴朗的', '☀️'], ['rainy', '下雨的', '🌧️'], ['cloudy', '多云的', '☁️'],
            ['windy', '有风的', '🌬️'], ['snowy', '下雪的', '🌨️'], ['warm', '温暖的', '🌞'], ['cool', '凉爽的', '🧊']
        ].forEach(([t, z, e]) => add('G6', t, z, e));
        // 七年级：序数词
        [['first', '第一'], ['second', '第二'], ['third', '第三'], ['fourth', '第四'], ['fifth', '第五'],
            ['sixth', '第六'], ['seventh', '第七'], ['eighth', '第八'], ['ninth', '第九'], ['tenth', '第十']
        ].forEach(([t, z]) => add('G7', t, z));
        // 八年级：方向 / 度量
        [['north', '北', '🧭'], ['south', '南', '🧭'], ['east', '东', '🧭'], ['west', '西', '🧭'],
            ['meter', '米', '📏'], ['kilometer', '千米', '📏'], ['gram', '克', '⚖️'], ['kilogram', '千克', '⚖️'],
            ['liter', '升', '🧪'], ['half', '一半', '➗']
        ].forEach(([t, z, e]) => add('G8', t, z, e));
        // 九年级：日期 / 时间表达
        [['date', '日期', '📅'], ['calendar', '日历', '🗓️'], ['weekday', '工作日', '📅'], ['weekend', '周末', '🏖️'],
            ['moment', '片刻', '⏳'], ['period', '时期', '📆'], ['century', '世纪', '🏛️'], ['decade', '十年', '📆'],
            ['future', '未来', '🔮'], ['past', '过去', '⏮️'], ['quarter', '四分之一', '🕒'], ['schedule', '日程', '📋']
        ].forEach(([t, z, e]) => add('G9', t, z, e));
        for (const r of optionalTsv('en_common_extra.tsv')) {
            add(r.grade, String(r.text || '').trim(), String(r.zh || '').trim(), String(r.emoji || '').trim());
        }

        const items = base.concat(extraByGrade.flat());
        const counts = [];
        let acc = base.length;
        counts.push(acc);
        for (let i = 1; i < GRADES.length; i++) { acc += extraByGrade[i].length; counts.push(acc); }
        writeCumulative(manifest, {
            lang: 'en', key: 'common', items, counts,
            label: '数字·时间·常用词 · 年级词库', playType: 'word'
        });
        console.log(`en/common: ${items.length} 条 → 切片 [${normalizeCounts(counts, items.length).join(',')}]`);
    }

    // ===== 11. 技能阶梯：字母 / 拼音 / 数字 =====
    tagNatural(manifest, {
        lang: 'en', key: 'alphabet',
        grades: ['幼儿园', '一年级', '二年级'],
        anchors: ['幼儿园 · 小写', '一年级 · 大写', '二年级 · 随机'],
        nameLabels: ['小写', '大写', '随机']
    });
    tagNatural(manifest, {
        lang: 'zh', key: 'pinyin',
        grades: ['幼儿园', '一年级', '二年级'],
        anchors: ['幼儿园 · 声母与单韵母', '一年级 · 复韵母与前鼻韵母', '二年级 · 后鼻韵母与整体认读音节'],
        nameLabels: ['声母与单韵母', '复韵母与前鼻韵母', '后鼻韵母与整体认读音节']
    });
    tagNatural(manifest, {
        lang: 'zh', key: 'numbers',
        grades: ['幼儿园', '一年级', '二年级', '三年级', '四年级'],
        anchors: ['幼儿园 · 阿拉伯数字 0–9', '一年级 · 一百以内的整数', '二年级 · 一千以内的整数', '三年级 · 大数 · 负数 · 小数', '四年级 · 分数与百分数'],
        nameLabels: ['初级', '一级', '二级', '三级', '四级']
    });

    // ===== 12. 中文拼词语：已是 10 个独立等级，只补年级标签 =====
    tagNatural(manifest, {
        lang: 'zh', key: 'word-pairs',
        grades: GRADES,
        anchors: GRADES.slice(),
        nameLabels: GRADES.slice()
    });

    manifest.generatedAt = new Date().toISOString().slice(0, 10);
    writeJson(MANIFEST, manifest);
    console.log('\nmanifest.json 已更新');
}

main();
