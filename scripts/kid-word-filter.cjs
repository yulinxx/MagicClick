// ===== 儿童安全 + 常用词过滤（组词 / 相关词清理）=====
// 目标：去掉 **不常见词**、**不适合儿童** 的词、**政治 / 暴力** 等不适内容。
// 被 `scripts/generate-char-words.cjs`（学汉字 `words`）与 `scripts/gen-pinyin-words.cjs`
//   （学拼音 `words`）共用；`scripts/kid-scan.cjs` 也复用 `KID_WORD_BLOCKLIST`。
//
// 用法：
//   const { isKidSafeWord, filterKidWords } = require('./kid-word-filter.cjs');
//   filterKidWords([{ text, pinyin }])

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'sources');
const DATA = path.join(__dirname, '..', 'data');

// common3500（常用字表；用于判定“不常见字/词”）
const common3500 = new Set(
    fs.existsSync(path.join(SRC, 'common3500.txt'))
        ? fs.readFileSync(path.join(SRC, 'common3500.txt'), 'utf-8').split(/\s+/).filter(Boolean)
        : []
);

// 儿童词库（data/zh/words_L*.json 等已精选的两字/三字儿童词，优先视为“常见”）
let _kidPool = null;
function kidPool() {
    if (_kidPool) return _kidPool;
    _kidPool = new Set();
    const dir = path.join(DATA, 'zh');
    try {
        if (fs.existsSync(dir)) {
            for (const f of fs.readdirSync(dir)) {
                if (!f.endsWith('.json')) continue;
                if (!(f.startsWith('words_L') || f.startsWith('chars_L') || f.startsWith('word-pairs_L'))) continue;
                const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
                for (const it of j.items || []) {
                    if (it.text) _kidPool.add(it.text);
                }
            }
        }
    } catch (e) { /* ignore */ }
    return _kidPool;
}

// ===== 儿童不适词黑名单（政治 / 暴力 / 违禁 / 不适儿童 / 生僻难懂）=====
// 用子串匹配：词里含这些片段即剔除。
const KID_BLOCK_SUBSTRINGS = [
    // —— 政治 ——
    '政治', '共产', '共产党', '中共', '国民党', '党委', '党支部', '党员', '政委', '政府',
    '主席', '总书记', '总理', '国家主席', '人民代表', '人大', '政协', '国务院', '中央',
    '习近平', '毛泽东', '邓小平', '江泽民', '胡锦涛', '李克强', '周恩来',
    '社会主义', '资本主义', '共产主义', '独裁', '专制', '革命', '夺权', '政权', '颠覆',
    '朝鲜', '朝鲜民主', '北朝鲜', '韩国统一', '台独', '港独', '藏独', '疆独', '两国论',
    '游行示威', '示威', '抗议', '罢工', '分裂', '恐怖', '极端',
    // —— 暴力 / 武器 ——
    '杀', '殺', '尸', '屍', '血', '腥', '暴力', '残暴', '虐待', '虐', '凶杀', '谋杀', '自杀', '自残',
    '爆炸', '炸弹', '炸药', '地雷', '手榴弹', '枪', '槍', '步枪', '手枪', '机枪', '炮', '炮弹',
    '刀', '砍', '刺', '捅', '棍', '殴', '打架', '斗殴', '凶狠', '残忍', '暴力',
    '战争', '战斗', '交战', '侵略', '杀害', '屠杀', '武器', '军火', '军国', '军事冲突',
    // —— 违禁 / 不良嗜好 ——
    '赌', '賭', '博彩', '赌博', '赌场', '彩票', '黑彩', '毒', '吸毒', '贩毒', '毒品', '海洛因', '冰毒',
    '烟', '香烟', '吸烟', '酒', '喝酒', '醉', '酗酒', '啤酒', '白酒', '色情', '淫', '嫖', '裸', '性侵',
    '帕金森', // 病名/不适儿童
    // —— 不适儿童 / 粗口 / 恐怖 ——
    '桑拿', '桑梓', '桑蚕', '桑园', '桑叶', '按摩', '保健', '丰胸', '减肥',
    '鬼', '鬼怪', '恶鬼', '妖怪', '妖', '邪', '恐怖', '惊悚', '残酷', '畸形', '怪胎',
    '森然', '森严', '森森', '阴森', '凄惨', '悲惨', '血腥', '惨烈',
    '混蛋', '王八蛋', '傻瓜', '笨蛋', '白痴', '废物', '垃圾', '狗屎', '操', '艹', '妈的', '他妈', '卧槽',
    // —— 生僻 / 难懂 / 旧时 / 骂词 ——
    '嗳', '捱', '聱', '蔼', '萼', '蕊', '鬱', '黯', '酥', '滥', '矮人', '熬清', '熬枯', '聱牙',
    '古指', '旧时', '生僻', '歧义', '偏僻', '古怪'
];

const KID_BLOCK_EXACT = new Set([
    // 明确列举（用户点名 / 儿童不宜）
    '桑拿', '森然', '森严', '森森', '阴森',
    '杀人', '自杀', '战争', '暴力', '政治', '党', '毒品', '赌博', '色情', '黄色', '情色'
]);

const CJK_RE = /[\u4e00-\u9fa5]/g;
const CJK_ONE_RE = /[\u4e00-\u9fa5]/;

function cjkChars(s) { return String(s || '').match(CJK_RE) || []; }

/** 是否被黑名单命中（子串 / 整词） */
function isBlocked(word) {
    const w = String(word == null ? '' : word).trim();
    if (!w) return true;
    if (KID_BLOCK_EXACT.has(w)) return true;
    for (const bad of KID_BLOCK_SUBSTRINGS) {
        if (bad && w.includes(bad)) return true;
    }
    return false;
}

/**
 * 是否“常见词”：长度合理、不含生僻字、不在黑名单；
 * 优先儿童词库；否则要求每个汉字都在 common3500。
 */
function isCommonWord(word, opts) {
    const w = String(word == null ? '' : word).trim();
    const o = opts || {};
    if (!w) return false;
    const chars = Array.from(w);
    const len = chars.length;
    const maxLen = o.maxLen != null ? o.maxLen : 4;
    if (len < 1 || len > maxLen) return false;
    if (isBlocked(w)) return false;
    if (!CJK_ONE_RE.test(w)) return o.allowNonCJK ? !isBlocked(w) : false;   // 纯中文场景
    if (kidPool().has(w)) return true;                                        // 已在儿童词库
    // 每个汉字都要常用
    const cjk = cjkChars(w);
    if (cjk.length !== len) return false;                                     // 含非汉字混杂
    for (const ch of cjk) if (!common3500.has(ch)) return false;
    return true;
}

/** 是否儿童安全 + 常用 */
function isKidSafeWord(word, opts) {
    return isCommonWord(word, opts);
}

/** 过滤 `words` 数组（元素 {text,pinyin} 或 string），保留顺序 */
function filterKidWords(words, opts) {
    const arr = Array.isArray(words) ? words : [];
    const out = [];
    const seen = new Set();
    for (const w of arr) {
        const text = String((w && (w.text || w.word)) != null ? (w.text || w.word) : w || '').trim();
        if (!text || seen.has(text)) continue;
        if (!isKidSafeWord(text, opts)) continue;
        seen.add(text);
        out.push(typeof w === 'string' ? text : w);
    }
    return out;
}

module.exports = {
    KID_WORD_BLOCKLIST: KID_BLOCK_SUBSTRINGS,
    KID_WORD_BLOCK_EXACT: KID_BLOCK_EXACT,
    common3500,
    kidPool,
    isBlocked,
    isCommonWord,
    isKidSafeWord,
    filterKidWords
};
