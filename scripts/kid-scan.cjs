#!/usr/bin/env node
// ====== 儿童安全扫描：中英文题库里找“冷门 / 不常见 / 难认”项 ======
// 不修改数据，只输出报告。目标：小学 / 初中 / 高中以下。
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(ROOT, 'scripts', 'sources');

const common3500 = new Set(
    fs.existsSync(path.join(SRC, 'common3500.txt'))
        ? fs.readFileSync(path.join(SRC, 'common3500.txt'), 'utf-8').split(/\s+/).filter(Boolean)
        : []
);

// 常见成语/儿童教材一般不该出现的偏僻古词、骂词、难懂古语；宽松扫描，宁可报出来供人工删。
const HARD_RE = /[嗳捱聱蔼蝶萼蕊鬱黯酥滥]|矮人|熬清|熬枯|聱牙|拔毛连茹|古指|旧时|◇|歧义|生僻/;
const CN_CHAR_RE = /[\u4e00-\u9fa5]/g;
const CN_TEXT_RE = /[\u4e00-\u9fa5]/;
const { isBlocked } = require('./kid-word-filter.cjs');

function loadJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf-8')); } catch { return null; } }

function scanFile(file, lang) {
    const data = loadJson(file);
    if (!data || !Array.isArray(data.items)) return [];
    const out = [];
    data.items.forEach((it, idx) => {
        if (!it) return;
        const rawText = it.text != null ? it.text : [it.left, it.right].filter(x => x != null).join('/');
        const text = String(rawText || '').trim();
        const label = `${path.basename(file)}[${idx}] ${text}`;
        if (!text) { out.push({ file, label, why: 'empty text' }); return; }
        if (HARD_RE.test(text)) out.push({ file, label, why: 'hard/rare marker in text' });
        if (HARD_RE.test(String(it.meaning || ''))) out.push({ file, label, why: 'hard marker in meaning: ' + String(it.meaning || '').slice(0, 30) });
        if (lang === 'zh' && CN_TEXT_RE.test(text)) {
            const chars = text.match(CN_CHAR_RE) || [];
            const unknown = chars.filter(c => !common3500.has(c));
            if (unknown.length) out.push({ file, label, why: 'not in common3500: ' + [...new Set(unknown)].join('') });
        }
        if (lang === 'zh' && it.pinyin != null && String(it.pinyin).includes('*')) out.push({ file, label, why: 'bad pinyin' });
        if (text.length > 30) out.push({ file, label, why: 'very long text' });
        // `words` 组词 / 相关词数组也要扫描（不常见 + 不适儿童 + 政治 / 暴力…）
        if (lang === 'zh' && Array.isArray(it.words)) {
            for (const w of it.words) {
                const wtext = String((w && (w.text || w.word)) || '').trim();
                if (!wtext) continue;
                if (isBlocked(wtext)) out.push({ file, label: label + ' -> words:' + wtext, why: 'kid-unsafe/uncommon word in words' });
                else if (HARD_RE.test(wtext)) out.push({ file, label: label + ' -> words:' + wtext, why: 'hard/rare marker in words' });
                else {
                    const wc = wtext.match(CN_CHAR_RE) || [];
                    const wUnknown = wc.filter(c => !common3500.has(c));
                    if (wUnknown.length) out.push({ file, label: label + ' -> words:' + wtext, why: 'word not in common3500: ' + [...new Set(wUnknown)].join('') });
                }
            }
        }
    });
    return out;
}

function main() {
    const langs = ['zh', 'en'];
    let total = 0;
    for (const lang of langs) {
        const dir = path.join(DATA, lang);
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
        const findings = [];
        for (const f of files) findings.push(...scanFile(path.join(dir, f), lang));
        total += findings.length;
        console.log(`\n=== ${lang}: ${findings.length} possible issues across ${files.length} files ===`);
        // 只打印前 80 条，避免刷屏；完整数量见 total
        findings.slice(0, 80).forEach(x => console.log(`- ${x.label}\n  why: ${x.why}\n  file: ${path.relative(ROOT, x.file)}`));
        if (findings.length > 80) console.log(`... (${findings.length - 80} more omitted)`);
    }
    console.log(`\nTotal possible issues: ${total}`);
    console.log('Not a guarantee that no child knows a word; this is a conservative scan for obscure/hard entries.');
}

main();
