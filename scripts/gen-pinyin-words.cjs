// ===== 学拼音：为每个拼音补充“相关词语”（多个，答对随机播一个）=====
// 在 data/zh/pinyin_L*.json 每条补 `words`（[{text,pinyin}]）：
//   - 完整音节（a/o/e/i/u/ü、ai…、ang…、zhi…、yi…）：含该音节的常见儿童词；
//   - 声母（b/p/m/f/d/t/n/l/g/k/h/j/q/x/zh/ch/sh/r/z/c/s）：含该声母的常见儿童词。
// 读音用 pinyin-pro 逐字取（无声调小写），仅从已生成的儿童词库里挑，不臆造词。
// 用法：node scripts/gen-pinyin-words.cjs

const fs = require('fs');
const path = require('path');
const { pinyin } = require('pinyin-pro');
const { isKidSafeWord } = require('./kid-word-filter.cjs');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const ZH = path.join(DATA, 'zh');

const INITIALS = new Set(['b','p','m','f','d','t','n','l','g','k','h','j','q','x','zh','ch','sh','r','z','c','s']);
const MAX_WORDS = 6;             // 每个拼音最多几个相关词
const KID_WORD_LEN = 2;          // 儿童词库里只取两字词做相关词

function basePy(ch) {
    return String(pinyin(ch, { toneType: 'none' })).trim().toLowerCase();
}
function wordParts(text) {
    return String(pinyin(text, { toneType: 'symbol' })).trim().split(/\s+/).filter(Boolean);
}
function baseOf(part) {
    // 去掉声调符号
    return part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[·̈]/g, '').toLowerCase();
}

function loadKidWords() {
    const out = []; const seen = new Set();
    const dirs = [ZH];
    for (const dir of dirs) {
        if (!fs.existsSync(dir)) continue;
        for (const f of fs.readdirSync(dir)) {
            if (!f.endsWith('.json')) continue;
            if (!(f.startsWith('words_L') || f.startsWith('chars_L'))) continue;
            let items = [];
            try { items = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')).items || []; } catch (e) {}
            for (const it of items) {
                const t = String(it.text || '').trim();
                if (Array.from(t).length !== KID_WORD_LEN) continue;
                if (!/[\u4e00-\u9fff]/.test(t)) continue;
                if (seen.has(t)) continue;
                if (!isKidSafeWord(t)) continue;   // 儿童安全 + 常用
                seen.add(t);
                out.push(t);
            }
        }
    }
    return out;
}

function main() {
    const kidWords = loadKidWords();
    // 预计算每个词的 base pinyin parts
    const annotated = kidWords.map(t => ({ text: t, parts: wordParts(t).map(baseOf), pinyin: wordParts(t).join(' ') }));

    const pinyinFiles = fs.existsSync(ZH) ? fs.readdirSync(ZH).filter(f => f.startsWith('pinyin_L') && f.endsWith('.json')).sort() : [];
    let totalAdded = 0;
    for (const f of pinyinFiles) {
        const file = path.join(ZH, f);
        const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
        for (const it of data.items || []) {
            const T = String(it.text || '').trim().toLowerCase();
            if (!T) continue;
            const isInitial = INITIALS.has(T);
            // pinyin item `text`：声母→含该声母的字；其余→含该音节的字
            const matches = annotated.filter(w =>
                w.parts.some(p => (isInitial ? p.startsWith(T) : p === T))
            );
            // 优先：不含示例字本身的、短词；稳定排序（不随机，可复现）
            const exampleChar = String(it.word || '').trim();
            matches.sort((a, b) => a.text.localeCompare(b.text, 'zh'));
            const words = matches.slice(0, MAX_WORDS).map(w => ({ text: w.text, pinyin: w.pinyin }));
            // 兜底：没找到匹配的儿童词时，用应用给的示例字（仅需不在黑名单；应用已选示例字）
            if (words.length === 0 && exampleChar) {
                words.push({ text: exampleChar, pinyin: wordParts(exampleChar).map(baseOf).join(' ') });
            }
            // 统一过滤：去掉不适儿童 / 政治 / 暴力 / 生僻（儿童词匹配项已是常见词；示例字保留）
            const { isBlocked } = require('./kid-word-filter.cjs');
            it.words = words.filter(w => w && w.text && !isBlocked(w.text));
            totalAdded += words.length;
        }
        fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf-8');
    }
    console.log(`[pinyin-words] 处理 ${pinyinFiles.length} 级；共补 ${totalAdded} 个相关词；儿童词池 ${kidWords.length}`);
}

module.exports = { main };
if (require.main === module) main();
