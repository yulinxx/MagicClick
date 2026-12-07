#!/usr/bin/env node
/**
 * 为「日常口语 / 成语 / 词语 等」生成幼儿园→初三的 10 档年级级数。
 *
 * 设计要点：
 * - 每个主题把所有现有等级的词条合并、去重，写出一个 *_grade-pool.json。
 * - manifest 的 10 个等级都指向这个池子，用 sliceTo 取「从最简单累计到第 N 档」的前缀。
 *   年级语义是累计式的：幼儿园只学最简单的子集，初三覆盖全部。
 * - 不改动任何原始数据分片，随时可以重跑本脚本重新切分。
 *
 * 低龄内容 curation（2025 重建）：
 * - words：种子表 words_L01.tsv（200 词）置顶 → kid-keep-words.txt（具体名词）紧随
 *   → 其余按「组成字最高教学字级 + 字数」排序 → kid-word-demote.txt（烟酒酒店等）沉底。
 * - idioms/poems：keep 列表置顶、demote 列表沉底，并覆盖低龄切片数量。
 * 目的：把成人/抽象/生僻词从幼儿园/一年级档清出去，只在高年级出现。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(ROOT, 'scripts', 'sources');
const MANIFEST = path.join(DATA, 'manifest.json');

const GRADES = ['幼儿园', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三'];

const TARGETS = [
    ['en', 'sentences', 'en'],
    ['zh', 'idioms', 'zh'],
    ['zh', 'words', 'zh'],
    ['zh', 'phrases', 'zh'],
    ['zh', 'poems', 'zh'],
    ['zh', 'antonyms', 'zh'],
    ['zh', 'synonyms', 'zh']
];

// 每个主题的 curation 配置：
//   seedFile  : TSV 种子词表（置顶，缺失则按 TSV 行补建条目）
//   keepFile  : 具体名词词表（紧随种子之后，不受字级排序影响）
//   keep      : 内联 keep 列表（idioms/poems 用）
//   demoteFile: 沉底词表（明确不适词，放到池子末尾）
//   demote    : 内联 demote 列表
//   matchField: 用于匹配 keep/demote/seed 的字段（poems 用 title，其余 text）
//   counts    : 10 档切片数覆盖，null 表示「取全部」（池子大小）
const CURATION = {
    'zh/words': {
        seedFile: 'words_L01.tsv',
        keepFile: 'kid-keep-words.txt',
        demoteFile: 'kid-word-demote.txt',
        matchField: 'text',
        counts: [200, 400, 560, 720, 880, 1040, 1180, 1320, 1430, null]
    },
    'zh/idioms': {
        keep: ['一心一意', '三心二意', '五颜六色'],
        demote: ['画蛇添足', '守株待兔', '井底之蛙', '亡羊补牢', '掩耳盗铃', '狐假虎威',
            '叶公好龙', '自相矛盾', '刻舟求剑', '杯弓蛇影', '对牛弹琴', '熟能生巧', '勤学苦练'],
        matchField: 'text',
        counts: [3, 6, 10, 14, 18, 23, 28, 33, 40, null]
    },
    'zh/poems': {
        keep: ['咏鹅', '静夜思', '春晓', '登鹳雀楼', '悯农', '池上', '画', '风'],
        demote: ['江雪', '所见', '古朗月行（节选）', '村居'],
        matchField: 'title',
        counts: [8, 10, 12, 13, 14, 15, 16, 17, 18, null]
    }
};

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n'); }
function listFile(name) {
    return fs.readFileSync(path.join(SRC, name), 'utf8').trim().split(/\s+/).filter(Boolean);
}
function readSeedTSV(name) {
    return fs.readFileSync(path.join(SRC, name), 'utf8').trim().split('\n')
        .map(line => {
            const [text, pinyin, meaning, emoji] = line.split('\t');
            return { text, pinyin, meaning, emoji };
        });
}

// 字 → 首次出现在 chars_L 的等级（教学字级），用于排序难度参考
let _charLevel = null;
function charLevel() {
    if (_charLevel) return _charLevel;
    _charLevel = new Map();
    for (let i = 1; i <= 18; i++) {
        const f = path.join(DATA, 'zh', `chars_L${String(i).padStart(2, '0')}.json`);
        if (!fs.existsSync(f)) continue;
        const d = readJson(f);
        for (const it of d.items || []) {
            const c = String(it.text || '');
            if (c && !_charLevel.has(c)) _charLevel.set(c, i);
        }
    }
    return _charLevel;
}
function maxCharLevel(text) {
    let m = 0;
    for (const ch of String(text || '')) {
        if (!/[\u4e00-\u9fa5]/.test(ch)) continue;
        const l = charLevel().get(ch);
        m = Math.max(m, l == null ? 99 : l); // 不在字表 → 视为最难
    }
    return m;
}

function itemKey(item) {
    if (item.left != null || item.right != null) {
        return String(item.left || '') + '|' + String(item.right || '');
    }
    return String(item.text || '') + '|' + String(item.zh || item.meaning || '');
}
function matchKey(item, field) { return String(item[field] || item.text || item.left || ''); }
function contentText(item) { return String(item.text || item.left || ''); }

// 原难度函数：仅按字面长度（无 curation 的主题仍用它，保持行为不变）
function difficulty(item, kind, idx) {
    const text = String(item.text || item.left || '');
    if (kind === 'en') return [text.trim().split(/\s+/).length, text.length, idx];
    const pairLen = item.left != null
        ? String(item.left).length + String(item.right || '').length
        : text.length;
    return [pairLen, String(item.pinyin || item.leftPinyin || '').split(/\s+/).length, idx];
}
function cmp(a, b) {
    for (let i = 0; i < a.key.length; i++) {
        if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
    }
    return 0;
}
function cumulativeCount(n, g) {
    if (g === GRADES.length) return n;
    const floor = Math.min(12, n);
    return Math.min(n, Math.max(floor, Math.round(n * (0.35 + 0.072 * (g - 1)))));
}

function rankItems(items, cur, kind) {
    const field = cur ? cur.matchField : 'text';
    const byKey = new Map();
    for (const it of items) {
        const k = matchKey(it, field);
        if (k && !byKey.has(k)) byKey.set(k, it);
    }
    const keepList = cur ? (cur.keep || (cur.keepFile ? listFile(cur.keepFile) : [])) : [];
    const demoteList = cur ? (cur.demote || (cur.demoteFile ? listFile(cur.demoteFile) : [])) : [];
    const demoteSet = new Set(demoteList);

    const placed = new Set();
    const out = [];
    const push = (it, k) => { if (k && !placed.has(k)) { placed.add(k); out.push(it); } };

    // 1) 种子置顶（缺失则按 TSV 补建）
    if (cur && cur.seedFile) {
        for (const s of readSeedTSV(cur.seedFile)) {
            const k = s.text;
            push(byKey.get(k) || s, k);
        }
    }
    // 2) keep 紧随
    for (const k of keepList) push(byKey.get(k), k);
    // 3) 中间：未放置且未 demote，按难度排序
    const middle = [];
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const k = matchKey(it, field);
        if (placed.has(k) || demoteSet.has(k)) continue;
        const key = cur
            ? [maxCharLevel(contentText(it)), contentText(it).length,
               String(it.pinyin || it.leftPinyin || '').split(/\s+/).length, i]
            : difficulty(it, kind, i);
        middle.push({ it, key });
    }
    middle.sort(cmp);
    for (const x of middle) push(x.it, matchKey(x.it, field));
    // 4) demote 沉底
    for (const k of demoteList) push(byKey.get(k), k);
    // 5) 兜底：任何未放置的条目（理论不应发生）
    for (const it of items) push(it, matchKey(it, field));
    return out;
}

function main() {
    const manifest = readJson(MANIFEST);
    for (const [lang, key, kind] of TARGETS) {
        const topic = manifest.languages[lang] && manifest.languages[lang].topics[key];
        if (!topic) throw new Error(`manifest 缺少 ${lang}/${key}`);
        const cur = CURATION[`${lang}/${key}`];

        const oldLevels = fs.readdirSync(path.join(DATA, lang))
            .filter(name => new RegExp(`^${key}_L\\d+\\.json$`).test(name))
            .sort()
            .map(name => ({ file: `${lang}/${name}` }));
        if (!oldLevels.length) throw new Error(`${lang}/${key} 没有可用等级文件`);

        const seen = new Set();
        const items = [];
        let sample = null;
        for (const lv of oldLevels) {
            const data = readJson(path.join(DATA, lv.file));
            if (!sample) sample = data;
            for (const it of data.items || []) {
                const k = itemKey(it);
                if (!k.trim() || seen.has(k)) continue;
                seen.add(k);
                items.push(it);
            }
        }
        if (!items.length) throw new Error(`${lang}/${key} 合并后为空`);

        const ranked = rankItems(items, cur, kind);
        const poolFile = `${lang}/${key}_grade-pool.json`;
        writeJson(path.join(DATA, poolFile), {
            schema: 'v1',
            language: lang,
            topic: key,
            label: `${topic.label} · 年级词池`,
            playType: sample.playType || topic.playType || 'word',
            ...(sample.playMode ? { playMode: sample.playMode } : {}),
            items: ranked
        });

        const n = ranked.length;
        const counts = cur && cur.counts
            ? cur.counts.map(c => c == null ? n : Math.min(c, n))
            : GRADES.map((_, i) => cumulativeCount(n, i + 1));
        // 保证末档 = 全部
        counts[counts.length - 1] = n;
        // 单调非降
        for (let i = 1; i < counts.length; i++) if (counts[i] < counts[i - 1]) counts[i] = counts[i - 1];

        topic.totalLevels = GRADES.length;
        topic.totalItems = n;
        topic.levels = GRADES.map((grade, i) => ({
            level: i + 1,
            file: poolFile,
            sliceTo: counts[i],
            count: counts[i],
            anchor: grade,
            name: grade
        }));
        console.log(`${lang}/${key}: ${n} 条 → 切片 [${counts.join(',')}]`);
    }
    writeJson(MANIFEST, manifest);
    console.log('manifest.json 已更新');
}
main();
