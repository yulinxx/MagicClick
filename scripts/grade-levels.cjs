#!/usr/bin/env node
/**
 * 为「日常口语 / 成语 / 词语 等」生成幼儿园→初三的 10 档年级级数。
 *
 * 设计要点：
 * - 每个主题把所有现有等级的词条合并、去重、按难度排序，写出一个 *_grade-pool.json。
 * - manifest 的 10 个等级都指向这个池子，用 sliceTo 取「从最简单累计到第 N 档」的前缀。
 *   年级语义是累计式的：幼儿园只学最简单的子集，初三覆盖全部。
 * - 不改动任何原始数据分片，随时可以重跑本脚本重新切分。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const MANIFEST = path.join(DATA, 'manifest.json');

const GRADES = ['幼儿园', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三'];

// lang/key → 是否按「英文句子词数」排序；中文按字面长度排序
const TARGETS = [
    ['en', 'sentences', 'en'],
    ['zh', 'idioms', 'zh'],
    ['zh', 'words', 'zh'],
    ['zh', 'phrases', 'zh'],
    ['zh', 'poems', 'zh'],
    ['zh', 'antonyms', 'zh'],
    ['zh', 'synonyms', 'zh']
];

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n'); }

function itemKey(item) {
    if (item.left != null || item.right != null) {
        return String(item.left || '') + '|' + String(item.right || '');
    }
    return String(item.text || '') + '|' + String(item.zh || item.meaning || '');
}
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

function main() {
    const manifest = readJson(MANIFEST);
    for (const [lang, key, kind] of TARGETS) {
        const topic = manifest.languages[lang] && manifest.languages[lang].topics[key];
        if (!topic) throw new Error(`manifest 缺少 ${lang}/${key}`);
        // 始终从原始分片（*_LNN.json）汇总，不读本脚本生成的年级池，保证可重复执行
        const oldLevels = fs.readdirSync(path.join(DATA, lang))
            .filter(name => new RegExp(`^${key}_L\\d+\\.json$`).test(name))
            .sort()
            .map(name => ({ file: `${lang}/${name}` }));
        if (!oldLevels.length) throw new Error(`${lang}/${key} 没有可用等级文件`);

        const seen = new Set();
        const items = [];
        let sample = null;
        for (const lv of oldLevels) {
            const file = path.join(DATA, lv.file);
            const data = readJson(file);
            if (!sample) sample = data;
            for (const it of data.items || []) {
                const k = itemKey(it);
                if (!k.trim() || seen.has(k)) continue;
                seen.add(k);
                items.push(it);
            }
        }
        if (!items.length) throw new Error(`${lang}/${key} 合并后为空`);

        const ranked = items.map((it, i) => ({ it, key: difficulty(it, kind, i) }))
            .sort(cmp).map(x => x.it);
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

        const counts = GRADES.map((_, i) => cumulativeCount(ranked.length, i + 1));
        topic.totalLevels = GRADES.length;
        topic.totalItems = ranked.length;
        topic.levels = GRADES.map((grade, i) => ({
            level: i + 1,
            file: poolFile,
            sliceTo: counts[i],
            count: counts[i],
            anchor: grade,
            name: grade
        }));
        console.log(`${lang}/${key}: ${ranked.length} 条 → ${GRADES.length} 档 (${counts.join(',')})`);
    }
    writeJson(MANIFEST, manifest);
    console.log('manifest.json 已更新');
}
main();
