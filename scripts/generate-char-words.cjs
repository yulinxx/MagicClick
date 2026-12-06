// 为「学汉字」的每个字附加组词示例（words 字段），供答对后随机播报。
//
// 运行：node scripts/generate-char-words.cjs
//
// 核心规则（多音字的正确性由「读音严格匹配」保证）：
//   1. 字条目自带 pinyin（如 乐=lè、重=zhòng、了=liǎo）。
//   2. 候选词用 pinyin-pro 整词转换取「该字在词中那个位置」的读音，
//      只有读音与字条目 pinyin 一致（忽略声调符号差异）的词才会被选中。
//      → 乐[lè] 只会得到 快乐/欢乐/乐趣，绝不会混入 音乐[yuè]。
//   3. 每个字 2~5 个词；优先 2 字词、优先高频、优先该字出现在词首。
//   4. 词自带整词拼音，便于以后展示/朗读时使用。
//
// 词源：chinese_words.txt（高频词表）+ 现有 words/idioms 数据 + char-words-extra.cjs（人工补充口语/姓氏/生僻字）。

const fs = require('fs');
const path = require('path');
const { pinyin } = require('pinyin-pro');
const EXTRA = require('./char-words-extra.cjs');
const { isKidSafeWord, isBlocked } = require('./kid-word-filter.cjs');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(__dirname, 'sources');
const MAX_WORDS = 5;
const MIN_WORDS = 2;

// pinyin-pro 词典对少数多音词的标注不符合普通话实际读音，这里显式排除，
// 避免教错孩子。格式：'字|词'（「着[zhe]」的 着地/着装/着墨 实读 zhuó；
// 「朝[cháo]朝阳」部分语境读 zhāo，但词典标 cháo 且地名也读 cháo，保留）。
const PINYIN_DICT_BLACKLIST = new Set([
    '着|着地', '着|着装', '着|着墨', '着|着落',
    '着|着慌', '着|着忙', '着|着笔', '着|着急', '着|着火',
]);

/**
 * 严格拼音匹配：直接比较带声调拼音字符串（pinyin-pro 两侧输出格式一致）。
 * ⚠️ 绝不能去掉声调！声调正是区分多音字的关键：
 *   为 wèi/wéi、少 shǎo/shào、只 zhī/zhǐ、兴 xīng/xìng 去调后会串音，
 *   导致「为[wèi]」选出「为主(wéi)」这类错误组词。
 */
function normPy(s) {
    return String(s || '').trim().toLowerCase();
}

/**
 * 轻声判定：词中读音是否为字条目读音的「轻声形式」（音段相同、词中无声调）。
 * 仅用于目标字不在词首时兜底（轻声几乎都出现在词尾，如 师傅/喇叭/刺猬/跳蚤）。
 * 这样 为主(wéi)/只有(zhǐ)/少年(shào) 这类词首异调词不会被误收。
 */
function isNeutralToneOf(wordPy, charPy) {
    const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const hasTone = s => /[\u0300-\u036fāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/u.test(s);
    return strip(wordPy) === strip(charPy) && !hasTone(wordPy) && hasTone(charPy);
}

/** 整词拼音数组（带声调符号）；长度与字数不一致时返回 null */
function wordPinyins(word) {
    const cs = Array.from(word);
    try {
        const arr = pinyin(word, { type: 'array', toneType: 'symbol' });
        return arr.length === cs.length ? arr : null;
    } catch (e) {
        return null;
    }
}

/** 收集所有候选词 → Set<词>；保持插入顺序，词频表在前即高频优先 */
function collectWordSources() {
    const set = new Set();
    const add = (w) => {
        const s = String(w == null ? '' : w).replace(/\s+/g, '').trim();
        if (!/^[一-龥]{2,5}$/.test(s)) return;
        if (isBlocked(s)) return;              // 剔除不适儿童 / 政治 / 暴力 / 生僻
        set.add(s);
    };

    // 1) 高频词表（文件本身按频序排列）
    const freqFile = path.join(SRC, 'chinese_words.txt');
    if (fs.existsSync(freqFile)) {
        for (const line of fs.readFileSync(freqFile, 'utf-8').split('\n')) {
            add((line.split(/\t+/)[0] || '').trim());
        }
    }

    // 2) 现有 words / idioms 数据（教育精选，优先度通过后面排序体现）
    for (const topic of ['words', 'idioms']) {
        const dir = path.join(DATA, 'zh');
        for (const f of fs.readdirSync(dir)) {
            if (!f.startsWith(topic + '_L') || !f.endsWith('.json')) continue;
            try {
                const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
                (j.items || []).forEach(it => add(it.text));
            } catch (e) {}
        }
    }

    // 3) 人工补充（口语 / 姓氏 / 拟声 / 生僻字）——追加到末尾
    for (const words of Object.values(EXTRA)) {
        String(words).split(/\s+/).filter(Boolean).forEach(add);
    }
    return Array.from(set);
}

/** 为每个候选词建立「字 → 读音匹配位置」的反向索引 */
function buildIndex(allWords, charPinyinMap) {
    const idx = new Map(); // char -> [{ word, wordPy, atHead }]
    for (const word of allWords) {
        const py = wordPinyins(word);
        if (!py) continue;
        const cs = Array.from(word);
        for (let i = 0; i < cs.length; i++) {
            const ch = cs[i];
            // 目标字在词中重复出现时（嚷嚷/慢慢），只用首次出现位置的读音判断，
            // 避免用后一个位置的轻声误收一个首字读音不符的词。
            if (cs.indexOf(ch) !== i) continue;
            if (PINYIN_DICT_BLACKLIST.has(ch + '|' + word)) continue;
            const cp = charPinyinMap.get(ch);
            if (!cp) continue;
            // 读音严格匹配（保留声调，多音字在此被正确过滤）
            const exact = normPy(py[i]) === normPy(cp);
            // 轻声兜底：仅目标字非词首（师傅/喇叭/刺猬等词尾轻声现象）
            const neutral = i > 0 && isNeutralToneOf(py[i], cp);
            if (!exact && !neutral) continue;
            const arr = idx.get(ch) || (idx.set(ch, []), idx.get(ch));
            arr.push({ word, wordPy: py, atHead: i === 0, neutral });
        }
    }
    return idx;
}

/** 给单个字挑选 2~5 个词 */
function pickWords(ch, cp, candidates, extraWords) {
    const extraSet = new Set((EXTRA[ch] || '').split(/\s+/).filter(Boolean));
    // 打分：人工补充优先(因多是词频表缺失的口语词) > 2字词 > 词首命中 > 词长短
    const scored = candidates.map((c, i) => {
        const len = Array.from(c.word).length;
        let score = 0;
        if (extraSet.has(c.word)) score += 1000;        // 人工补充优先收录
        if (len === 2) score += 300;                     // 二字词最适儿童
        else if (len === 3) score += 150;
        else if (len === 4) score += 60;
        if (c.atHead) score += 80;                       // 字在词首
        if (c.neutral) score -= 200;                     // 轻声匹配略降权，严格同调优先
        score += Math.max(0, 50 - i * 0.05);             // 极轻微的顺序偏好（稳定排序）
        return { ...c, score, len };
    });
    scored.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));

    const seen = new Set();
    const out = [];
    for (const c of scored) {
        if (seen.has(c.word)) continue;
        if (!isKidSafeWord(c.word)) continue;   // 儿童安全 + 常用
        seen.add(c.word);
        out.push({ text: c.word, pinyin: c.wordPy.join(' ') });
        if (out.length >= MAX_WORDS) break;
    }
    return out;
}

function main() {
    console.log('=== 生成汉字组词 words 字段 ===\n');

    // 1) 读字表：text -> pinyin（保留首次出现顺序）
    const charPinyinMap = new Map();
    const files = [];
    for (let lv = 1; lv <= 30; lv++) {
        const f = path.join(DATA, 'zh', `chars_L${String(lv).padStart(2, '0')}.json`);
        if (!fs.existsSync(f)) continue;
        const j = JSON.parse(fs.readFileSync(f, 'utf-8'));
        files.push({ f, j });
        for (const it of j.items || []) {
            if (it.text && it.pinyin && !charPinyinMap.has(it.text)) {
                charPinyinMap.set(it.text, it.pinyin);
            }
        }
    }
    console.log(`字表：${charPinyinMap.size} 字，${files.length} 个等级文件`);

    // 2) 词源 + 索引
    const allWords = collectWordSources();
    console.log(`候选词源：${allWords.length} 个词`);
    const idx = buildIndex(allWords, charPinyinMap);

    // 3) 逐字挑选并写回
    let withWords = 0, shortWords = 0, totalWords = 0;
    const shortList = [];
    for (const { f, j } of files) {
        for (const it of j.items || []) {
            const cp = it.pinyin || charPinyinMap.get(it.text);
            const cands = idx.get(it.text) || [];
            let words = pickWords(it.text, cp, cands, EXTRA);
            // 兜底：极少数字在词表中确实找不到匹配词时，用「字+字」叠词等极简方式
            if (words.length < MIN_WORDS) {
                const fallback = fallbackWords(it.text, cp);
                const have = new Set(words.map(w => w.text));
                for (const w of fallback) {
                    if (!have.has(w.text)) { words.push(w); have.add(w.text); }
                    if (words.length >= MIN_WORDS) break;
                }
            }
            it.words = words;
            totalWords += words.length;
            if (words.length >= MIN_WORDS) withWords++;
            else { shortWords++; shortList.push(`${it.text}[${cp}]:${words.map(w => w.text).join('/')}`); }
        }
        fs.writeFileSync(f, JSON.stringify(j, null, 2), 'utf-8');
    }

    console.log(`\n完成：${withWords} 字达到 ≥${MIN_WORDS} 词，${shortWords} 字不足，共 ${totalWords} 个词`);
    if (shortList.length) console.log('不足示例：\n  ' + shortList.slice(0, 40).join('\n  '));

    // 4) 多音字抽检
    console.log('\n--- 多音字抽检 ---');
    for (const ch of ['乐', '重', '了', '长', '行', '和', '朝', '地', '得', '着']) {
        const it = findItem(files, ch);
        if (it) console.log(`${ch}[${it.pinyin}] → ${(it.words || []).map(w => w.text).join('、')}`);
    }
}

/** 极端兜底：尽量造出读音正确的二字词（多为叠字或常见搭配） */
function fallbackWords(ch, cp) {
    const out = [];
    const pairs = [ch + ch, ch + '的', '好' + ch, ch + '子'];
    for (const w of pairs) {
        const py = wordPinyins(w);
        if (!py) continue;
        // 目标字在词中的读音需与字条目一致（叠词两次都要核对）
        const ok = Array.from(w).every((c, i) => c !== ch || normPy(py[i]) === normPy(cp));
        if (ok && isKidSafeWord(w)) out.push({ text: w, pinyin: py.join(' ') });
    }
    return out;
}

function findItem(files, ch) {
    for (const { j } of files) {
        const it = (j.items || []).find(x => x.text === ch);
        if (it) return it;
    }
    return null;
}

main();
