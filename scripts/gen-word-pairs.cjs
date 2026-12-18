// ===== 拼词语 (word-pairs) 数据生成 =====
// 生成 data/zh/word-pairs_L*.json + data/en/word-pairs_L*.json，并在 manifest 注册 `word-pairs` 主题。
//
// 题目结构（每条一个可组合的词语）：
//   text        完整词语（中文两字词 / 英语复合词）
//   left/right  两个组成部分（中文两个字 / 英语两个词）
//   pinyin      完整词语拼音（仅中文）
//   leftPinyin/rightPinyin  两个部分各自拼音（仅中文）
//   emoji       装饰
//   blockedLeft/blockedRight 与该部分还能组成别的词的“另一半”，出题时不能当干扰项
//
// 用法：node scripts/gen-word-pairs.cjs  （或 npm run data，它会先跑本脚本再重建 manifest）

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(__dirname, 'sources');

let pinyinFn = null;
try { pinyinFn = require('pinyin-pro').pinyin; } catch (_e) { pinyinFn = null; }

const TOPIC_KEY = 'word-pairs';
const TOPIC_LABEL_ZH = '拼词语';
const TOPIC_LABEL_EN = '拼词语';
const PLAY_TYPE = 'word-pair';

const ZH_PER_LEVEL = 48;
const ZH_MAX_LEVELS = 10;
const EN_PER_LEVEL = 30;

function py(text) {
    if (!pinyinFn) return '';
    return String(pinyinFn(String(text == null ? '' : text), { toneType: 'symbol' })).trim();
}
function pyParts(word) {
    return py(word).split(/\s+/).filter(Boolean);
}
function isHanzi(s) { return /[\u4e00-\u9fff]/.test(s); }

function writeJSON(rel, obj) {
    const file = path.join(DATA, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf-8');
}
function cleanLevels(lang, key) {
    const dir = path.join(DATA, lang);
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(key + '_L') && f.endsWith('.json')) fs.unlinkSync(path.join(dir, f));
    }
}
function chunk(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }

/** 为每条目标计算“干扰项黑名单”：还能与本条某一半组成别的词的另一半 */
function computeBlocked(items) {
    const byLeft = new Map();   // left -> Set(right)
    const byRight = new Map();  // right -> Set(left)
    for (const it of items) {
        if (!byLeft.has(it.left)) byLeft.set(it.left, new Set());
        byLeft.get(it.left).add(it.right);
        if (!byRight.has(it.right)) byRight.set(it.right, new Set());
        byRight.get(it.right).add(it.left);
    }
    for (const it of items) {
        const br = Array.from(byLeft.get(it.left) || []).filter(x => x !== it.right).sort();
        const bl = Array.from(byRight.get(it.right) || []).filter(x => x !== it.left).sort();
        it.blockedRight = br;
        it.blockedLeft = bl;
    }
}

// ================= 中文 =================
function genZhWordPairs() {
    const dir = path.join(DATA, 'zh');
    const files = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter(f => f.startsWith('words_L') && f.endsWith('.json')).sort()
        : [];
    const words = [];
    const seen = new Set();
    for (const f of files) {
        let items = [];
        try { items = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')).items || []; } catch (_e) { /* ignore */ }
        for (const it of items) {
            const text = String(it.text || '').trim();
            const n = Array.from(text).length;
            if (n !== 2 && n !== 3) continue;                // 两字词 + 三字词
            if (!isHanzi(text)) continue;
            if (seen.has(text)) continue;
            seen.add(text);
            words.push({ text, emoji: it.emoji || '', meaning: it.meaning || '' });
        }
    }

    // 单字汉字的兜底拼音（优先用整词拼音切分，拿不到再逐字取）
    const charPy = new Map();
    const noteChar = (ch, p) => { if (ch && p && !charPy.has(ch)) charPy.set(ch, p); };

    const raw = words.map(w => {
        const parts = Array.from(w.text);
        const n = parts.length;
        let sylls = pyParts(w.text);
        if (sylls.length !== n) sylls = parts.map(ch => py(ch));
        const partPinyins = sylls.slice(0, n).map((x, i) => x || py(parts[i]));
        parts.forEach((ch, i) => noteChar(ch, partPinyins[i]));
        const base = {
            text: w.text,
            pinyin: partPinyins.filter(Boolean).join(' '),
            // 拆成 N 个部分（两字词 N=2，三字词 N=3）：只提示一个，选另外一个或两个
            parts: parts.map((ch, i) => ({ text: ch, pinyin: partPinyins[i] || '' })),
            partPinyins,
            left: parts[0],
            right: parts[n - 1],
            leftPinyin: partPinyins[0] || '',
            rightPinyin: partPinyins[n - 1] || '',
            emoji: w.emoji,
            ...(w.meaning ? { meaning: w.meaning } : {})
        };
        if (n === 3) { base.mid = parts[1]; base.midPinyin = partPinyins[1] || ''; }
        return base;
    });

    // 任意两个部分相同（爸爸/妈妈/星星…）不出：组合关系不清晰
    const filtered = raw.filter(it => new Set(it.parts.map(p => p.text)).size === it.parts.length && it.parts.length >= 2);
    // 缺拼音的不出
    const clean = filtered.filter(it => it.parts.every(p => p.pinyin));

    // 兜底补全拼音（保险）
    for (const it of clean) {
        for (const part of it.parts) {
            if (!part.pinyin) part.pinyin = charPy.get(part.text) || py(part.text);
        }
        it.partPinyins = it.parts.map(p => p.pinyin || '');
        it.pinyin = it.partPinyins.filter(Boolean).join(' ');
        it.leftPinyin = it.partPinyins[0] || '';
        it.rightPinyin = it.partPinyins[it.parts.length - 1] || '';
    }

    // 两字词优先，但保留三字词名额（支持“选另外两个字”）
    const twoChar = clean.filter(it => it.parts.length === 2);
    const threeChar = clean.filter(it => it.parts.length === 3);
    const cap = ZH_PER_LEVEL * ZH_MAX_LEVELS;
    const reserve3 = Math.min(threeChar.length, Math.floor(cap * 0.25));   // 给三字词留名额
    const capped = twoChar.slice(0, cap - reserve3).concat(threeChar.slice(0, reserve3));
    computeBlocked(capped);
    writeLevels('zh', '拼词语', capped, ZH_PER_LEVEL, /*withPinyin*/ true);
    return { totalItems: Math.min(clean.length, ZH_PER_LEVEL * ZH_MAX_LEVELS), totalLevels: Math.min(ZH_MAX_LEVELS, chunk(capped, ZH_PER_LEVEL).length) };
}

// ================= 英文 =================
function readEnCompoundZh() {
    const map = new Map();
    const file = path.join(SRC, 'en_compound_zh.tsv');
    if (!fs.existsSync(file)) return map;
    for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.startsWith('#')) continue;
        const [word, zh] = s.split('\t').map(x => (x == null ? '' : x.trim()));
        if (word && zh) map.set(word.toLowerCase(), zh);
    }
    return map;
}

function genEnWordPairs() {
    const file = path.join(SRC, 'en_compounds.tsv');
    const enCompoundZh = readEnCompoundZh();
    const rows = [];
    if (fs.existsSync(file)) {
        for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
            const s = line.trim();
            if (!s || s.startsWith('#')) continue;
            const [left, right, combined, emoji, diff] = s.split('\t').map(x => (x == null ? '' : x.trim()));
            if (!left || !right || !combined) continue;
            if (left.toLowerCase() === right.toLowerCase()) continue;
            rows.push({ left, right, text: combined, emoji: emoji || '', difficulty: Number(diff) || 1 });
        }
    }
    // 去重（同 left+right 只保留一条；保留更低难度）
    const map = new Map();
    for (const r of rows) {
        const key = r.left.toLowerCase() + '|' + r.right.toLowerCase();
        const prev = map.get(key);
        if (!prev || r.difficulty < prev.difficulty) map.set(key, r);
    }
    const list = Array.from(map.values()).sort((a, b) =>
        (a.difficulty - b.difficulty) || a.text.localeCompare(b.text));

    const items = list.map(r => {
        const zh = enCompoundZh.get(String(r.text || '').toLowerCase()) || '';
        return {
            text: r.text,
            left: r.left,
            right: r.right,
            emoji: r.emoji,
            ...(zh ? { zh } : {}),
            ...(r.difficulty ? { difficulty: r.difficulty } : {})
        };
    });
    computeBlocked(items);

    writeLevels('en', '拼词语', items, EN_PER_LEVEL, /*withPinyin*/ false);
    return { totalItems: items.length, totalLevels: chunk(items, EN_PER_LEVEL).length };
}

function writeLevels(lang, label, items, perLevel, _withPinyin) {
    cleanLevels(lang, TOPIC_KEY);
    const levels = chunk(items, perLevel);
    if (levels.length === 0) levels.push([]);
    levels.forEach((lvlItems, idx) => {
        const lv = idx + 1;
        const out = {
            schema: 'v1', language: lang, topic: TOPIC_KEY, level: lv,
            label: `${label} · L${lv}`, playType: PLAY_TYPE,
            items: lvlItems
        };
        writeJSON(`${lang}/${TOPIC_KEY}_L${String(lv).padStart(2, '0')}.json`, out);
    });
}

// ================= manifest 注册 =================
function registerManifest() {
    const file = path.join(DATA, 'manifest.json');
    if (!fs.existsSync(file)) return;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const specs = [
        { lang: 'zh', label: TOPIC_LABEL_ZH, icon: '🧩', emoji: '🔤' },
        { lang: 'en', label: TOPIC_LABEL_EN, icon: '🧩', emoji: '🔤' }
    ];
    for (const s of specs) {
        const langObj = (manifest.languages || {})[s.lang];
        if (!langObj) continue;
        langObj.topics = langObj.topics || {};
        const dir = path.join(DATA, s.lang);
        const files = fs.existsSync(dir)
            ? fs.readdirSync(dir).filter(f => f.startsWith(TOPIC_KEY + '_L') && f.endsWith('.json')).sort()
            : [];
        const levels = files.map((f, i) => {
            const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
            const level = d.level != null ? d.level : i + 1;
            return { level, file: `${s.lang}/${f}`, count: (d.items || []).length, anchor: `L${level}` };
        });
        langObj.topics[TOPIC_KEY] = {
            id: `${s.lang}-${TOPIC_KEY}`,
            label: s.label,
            icon: s.icon,
            emoji: s.emoji,
            playType: PLAY_TYPE,
            totalItems: levels.reduce((a, l) => a + l.count, 0),
            totalLevels: levels.length,
            levels
        };
    }
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
}

function genWordPairs() {
    console.log('[word-pairs] 中文拼词语…');
    const zh = genZhWordPairs();
    console.log(`  zh: ${zh.totalItems} 条 / ${zh.totalLevels} 级`);
    console.log('[word-pairs] 英文拼词语…');
    const en = genEnWordPairs();
    console.log(`  en: ${en.totalItems} 条 / ${en.totalLevels} 级`);
    registerManifest();
    console.log('[word-pairs] manifest 已注册');
    return { zh, en };
}

module.exports = { genWordPairs };

if (require.main === module) genWordPairs();
