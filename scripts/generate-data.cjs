// 一次性生成所有 data/*.json 等级文件。
// 运行方式：node scripts/generate-data.cjs

const fs = require('fs');
const path = require('path');

// === 拼音 / 繁简 ===
const { pinyin } = require('pinyin-pro');
const OpenCC = require('opencc-js');
const toTrad = OpenCC.Converter({ from: 'cn', to: 'tw' });

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SRC = path.join(__dirname, 'sources');

// 唯一真相：canonical id 与 manifest key 的映射（与 js/config.js / data.js 一致）
const TOPIC_META = {
    'zh-chars':    { lang: 'zh', key: 'chars',    label: '学汉字',   icon: '🀄', emoji: '⛵', playType: 'single' },
    'zh-words':    { lang: 'zh', key: 'words',    label: '学词语',   icon: '📖', emoji: '🛳️', playType: 'word' },
    'zh-antonyms': { lang: 'zh', key: 'antonyms', label: '学近反义词', icon: '↔️', emoji: '🎮', playType: 'pair', pairMode: 'antonym' },
    'zh-synonyms': { lang: 'zh', key: 'synonyms', label: '学同义词', icon: '✨', emoji: '🌟', playType: 'pair', pairMode: 'synonym', hiddenInMenu: true },
    'zh-idioms':   { lang: 'zh', key: 'idioms',   label: '学成语',   icon: '🎋', emoji: '🐉', playType: 'word' },
    'zh-phrases':  { lang: 'zh', key: 'phrases',  label: '词句组合', icon: '💝', emoji: '🎁', playType: 'phrase' },
    'zh-poems':    { lang: 'zh', key: 'poems',    label: '学古诗',   icon: '📜', emoji: '📜', playType: 'phrase', playMode: 'static-order' },
    'zh-pinyin':   { lang: 'zh', key: 'pinyin',   label: '学拼音',   icon: '🔡', emoji: '🚂', playType: 'single' },
    'zh-numbers':  { lang: 'zh', key: 'numbers',  label: '学数字',   icon: '🐼', emoji: '🎲', playType: 'single' },
    'en-alphabet': { lang: 'en', key: 'alphabet', label: '学字母',   icon: '🔤', emoji: '✈️', playType: 'single' },
    'en-words':    { lang: 'en', key: 'words',    label: '学单词',   icon: '📝', emoji: '🚀', playType: 'word' },
    'en-common':   { lang: 'en', key: 'common',   label: '数字·星期·月份', icon: '🔢', emoji: '📅', playType: 'word', hiddenInMenu: true },
    'en-sentences':{ lang: 'en', key: 'sentences',label: '日常口语', icon: '💬', emoji: '💬', playType: 'sentence', playMode: 'static-order' },
    'en-dialogues':{ lang: 'en', key: 'dialogues',label: '对话', icon: '🗣️', emoji: '💬', playType: 'dialogue', playMode: 'dialogue' }
};

/** 用 pinyin-pro 取拼音（带声调符号），整词一次性转换保留语境 */
function py(text) {
    return pinyin(String(text == null ? '' : text), { toneType: 'symbol' }).trim();
}
/** 简→繁 */
function trad(text) {
    const s = String(text == null ? '' : text);
    const t = toTrad(s);
    return t || s;
}
/** 汉字是否可拼音（pinyin-pro 输出含原字母则视为失败） */
function hasPinyin(ch) {
    const r = pinyin(ch, { toneType: 'symbol' });
    return !!r && r !== ch && /[a-zü]/i.test(r);
}

// ===== 数学题中文读法（负数 / 小数 / 分数 / 百分数）=====
const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const CN_UNITS = ['', '十', '百', '千'];

function readSection(n) {
    let str = '';
    let unit = 0;
    let zero = false;
    while (n > 0) {
        const v = n % 10;
        if (v === 0) {
            if (str && !zero) zero = true;
        } else {
            if (zero) { str = '零' + str; zero = false; }
            str = CN_DIGITS[v] + CN_UNITS[unit] + str;
        }
        n = Math.floor(n / 10);
        unit++;
    }
    return str;
}

/** 整数读法：-100000 ~ 100000，例如 10001 → 一万零一 */
function readInteger(n) {
    const neg = n < 0;
    n = Math.abs(Math.trunc(n));
    if (n === 0) return '零';
    const wan = Math.floor(n / 10000);
    const rest = n % 10000;
    let str = '';
    if (wan > 0) {
        str = readSection(wan) + '万';
        if (rest > 0) {
            if (rest < 1000) str += '零';
            str += readSection(rest);
        }
    } else {
        str = readSection(rest);
    }
    str = str.replace(/^一十/, '十');
    return (neg ? '负' : '') + str;
}

/** 普通数字读法：-123.45 → 负一百二十三点四五 */
function readNumberText(text) {
    const s = String(text).trim();
    const neg = s.startsWith('-');
    const body = neg ? s.slice(1) : s;
    const parts = body.split('.');
    let out = readInteger(Number(parts[0] || '0'));
    if (parts.length > 1) {
        out += '点' + Array.from(parts[1]).map(d => CN_DIGITS[Number(d)] || '').join('');
    }
    return (neg ? '负' : '') + out;
}

/** 分数读法：1/2 → 二分之一 */
function readFractionText(text) {
    const m = String(text).match(/^(-?)(\d+)\/(\d+)$/);
    if (!m) return String(text);
    return (m[1] ? '负' : '') + readInteger(Number(m[3])) + '分之' + readInteger(Number(m[2]));
}

/** 百分数读法：12.5% → 百分之十二点五 */
function readPercentText(text) {
    const s = String(text).trim();
    const neg = s.startsWith('-');
    const body = (neg ? s.slice(1) : s).replace(/%$/, '');
    return (neg ? '负' : '') + '百分之' + readNumberText(body);
}

function readMathText(text) {
    const s = String(text).trim();
    if (s.endsWith('%')) return readPercentText(s);
    if (s.includes('/')) return readFractionText(s);
    return readNumberText(s);
}

function mathItems(values) {
    return values.map(v => {
        const text = typeof v === 'string' ? v : String(v);
        return { text, word: readMathText(text) };
    });
}

function writeJSON(fileRel, obj) {
    const full = path.join(DATA, fileRel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, JSON.stringify(obj, null, 2), 'utf-8');
}

// 去重，**绝不循环填充**；target 为空表示全部，target 仅作为上限
function expandPool(pool, target) {
    const is2D = pool.length > 0 && Array.isArray(pool[0]);
    const unique = is2D
        ? Array.from(new Map(pool.map(x => [x.join('|'), x])).values())
        : Array.from(new Set(pool));
    if (target == null) return unique;
    return unique.slice(0, target);
}

function buildFile({ schema = 'v1', language, topic, level, label, playType, extra = {}, items, targetCount }) {
    return { schema, language, topic, level, label, playType, ...extra, items: expandPool(items, targetCount) };
}

// ===== 通用工具 =====
function dedupeBy(arr, keyFn) {
    const seen = new Set(); const out = [];
    for (const x of arr) { const k = keyFn(x); if (seen.has(k)) continue; seen.add(k); out.push(x); }
    return out;
}
function chunk(arr, n) {
    const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out;
}
function cleanLevels(lang, key) {
    const dir = path.join(DATA, lang);
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(key + '_L') && f.endsWith('.json')) fs.unlinkSync(path.join(dir, f));
    }
}
function py1(text) { return py(text); }

// makemeahanzi 释义表（离线）
let _mmah = null;
function mmah() {
    if (_mmah) return _mmah;
    _mmah = new Map();
    try {
        const file = path.join(SRC, 'mmah_dictionary.txt');
        if (fs.existsSync(file)) {
            for (const line of fs.readFileSync(file, 'utf-8').split(/\n/)) {
                if (!line.trim()) continue;
                try { const o = JSON.parse(line); if (o.character) _mmah.set(o.character, o); } catch {}
            }
        }
    } catch {}
    return _mmah;
}
function meaningFor(c) {
    const o = mmah().get(c);
    const d = o && o.definition ? String(o.definition).trim() : '';
    return d;
}
function loadCommonChars() {
    try {
        const file = path.join(SRC, 'common3500.txt');
        if (!fs.existsSync(file)) return [];
        return fs.readFileSync(file, 'utf-8').split(/\s+/).filter(Boolean);
    } catch { return []; }
}
// 懒加载英文释义源（可选，无则降级）
function loadJsonSource(name) {
    try { const f = path.join(SRC, name); if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf-8')); } catch {}
    return null;
}

// ===== 汉字分级数据 =====
const CHARS_L01 = [
    ['人','rén','people','👤'], ['口','kǒu','mouth','👄'], ['日','rì','sun day','☀️'],
    ['月','yuè','moon month','🌙'], ['水','shuǐ','water','💧'], ['火','huǒ','fire','🔥'],
    ['山','shān','mountain','⛰️'], ['木','mù','tree wood','🌲'], ['土','tǔ','soil','🟫'],
    ['天','tiān','sky day','🌤️'], ['地','dì','ground','🌍'], ['大','dà','big',''],
    ['小','xiǎo','small',''], ['上','shàng','up','⬆️'], ['下','xià','down','⬇️'],
    ['中','zhōng','middle',''], ['好','hǎo','good','👍'], ['美','měi','beautiful','😍'],
    ['爱','ài','love','❤️'], ['家','jiā','home','🏠'], ['学','xué','learn','📚'],
    ['鸟','niǎo','bird','🐦'], ['鱼','yú','fish','🐟'], ['马','mǎ','horse','🐴'],
    ['车','chē','car','🚗'], ['门','mén','door','🚪'], ['笔','bǐ','pen','🖊️'],
    ['书','shū','book','📖'], ['见','jiàn','see','👀'], ['说','shuō','speak','💬'],
    ['读','dú','read','📖'], ['写','xiě','write','✍️'], ['来','lái','come','➡️'],
    ['去','qù','go','⬅️'], ['吃','chī','eat','🍴'], ['喝','hē','drink','🥤'],
    ['睡','shuì','sleep','😴'], ['看','kàn','look','👀'], ['听','tīng','listen','👂'],
    ['走','zǒu','walk','🚶'], ['跑','pǎo','run','🏃'], ['飞','fēi','fly','✈️'],
    ['笑','xiào','laugh','😄'], ['哭','kū','cry','😢'], ['花','huā','flower','🌸'],
    ['草','cǎo','grass','🌿'], ['叶','yè','leaf','🍃'], ['雨','yǔ','rain','🌧️'],
    ['雪','xuě','snow','❄️'], ['风','fēng','wind','🌬️'], ['河','hé','river','🏞️'],
    ['海','hǎi','sea','🌊'], ['湖','hú','lake','💧'], ['石','shí','stone','🪨'],
    ['林','lín','forest','🌲'], ['森','sēn','deep forest','🌳'], ['田','tián','field','🌾'],
    ['力','lì','power','💪'], ['手','shǒu','hand','✋'], ['目','mù','eye','👁️'],
    ['耳','ěr','ear','👂'], ['足','zú','foot','🦶'], ['牙','yá','tooth','🦷'],
    ['心','xīn','heart','❤️'], ['父','fù','father','👨'], ['母','mǔ','mother','👩'],
    ['子','zǐ','son','👦'], ['女','nǚ','daughter','👧'], ['男','nán','male','♂'],
    ['光','guāng','light','💡'], ['明','míng','bright','💡'], ['暗','àn','darkness','🌑'],
    ['白','bái','white','⚪'], ['黑','hēi','black','⚫'], ['红','hóng','red','🔴'],
    ['黄','huáng','yellow','🟡'], ['蓝','lán','blue','🔵'], ['绿','lǜ','green','🟢'],
    ['前','qián','front','➡️'], ['后','hòu','back','⬅️'], ['左','zuǒ','left','👈'],
    ['右','yòu','right','👉'], ['春','chūn','spring','🌱'], ['夏','xià','summer','🌞'],
    ['秋','qiū','autumn','🍂'], ['冬','dōng','winter','⛄'], ['金','jīn','gold','🥇'],
    ['银','yín','silver','🥈'], ['铜','tóng','copper',''], ['铁','tiě','iron','⚙️'],
    ['一','yī','one','1️⃣'], ['二','èr','two','2️⃣'], ['三','sān','three','3️⃣'],
    ['四','sì','four','4️⃣'], ['五','wǔ','five','5️⃣'], ['六','liù','six','6️⃣'],
    ['七','qī','seven','7️⃣'], ['八','bā','eight','8️⃣'], ['九','jiǔ','nine','9️⃣'],
    ['十','shí','ten','🔟'], ['百','bǎi','hundred','💯'], ['千','qiān','thousand',''],
    ['万','wàn','ten-thousand',''], ['零','líng','zero','0️⃣']
];

const CHARS_EXT = '我 你 他 她 它 们 这 那 哪 谁 什 么 怎 么 如 果 但 是 因 为 所 以 不 没 有 只 要 还 是 或 者 和 跟 同 与 及 等 于 比 较 更 最 非 常 很 太 也 都 就 才 又 再 已 经 正 在 马 上 起 大 家 自 己 别 人 东 西 事 情 地 方 时 间 日 期 年 月 时 分 秒 今 天 昨 天 明 天 现 在 过 去 将 来 星 期 礼 拜 早 晨 中 午 下 午 傍 晚 晚 上 深 夜 上 午 夜 里 同 学 朋 友 老 师 学 生 校 长 教 授 医 生 护 士 警 察 司 机 工 人 农 民 军 人 厨 师 演 员 歌 手 画 家 作 家 记 者 律 师 会 计 经 理 总 裁 员 工 老 板 客 户 伙 伴 邻 居 亲 戚 同 事 陌 生 人 男 孩 女 孩 小 孩 大 人 老 人 婴 儿 成 人 少 年 青 年 壮 年 中 年 貌 美 帅 气 可 爱 活 泼 文 静 聪 明 愚 蠢 勤 劳 懒 惰 勇 敢 胆 小 善 良 凶 恶 温 和 暴 躁 乐 观 悲 观 高 兴 伤 心 生 气 害 怕 惊 讶 讨 厌 喜 欢 热 爱 冷 淡 积 极 消 极 认 真 马 虎 仔 细 粗 心 诚 实 虚 伪 谦 虚 骄 傲 礼 貌 粗 鲁 友 好 敌 意 合 作 竞 争 信 任 怀 疑 尊 敬 轻 视 了 解 误 解 相 信 猜 疑 原 谅 报 复 感 恩 忘 恩 忠 诚 背 叛 坚 强 软 弱 独 立 依 赖 自 信 自 卑 自 尊 自 责 自 私 大 度 小 气 节 俭 浪 费 勤 奋 奢 侈 朴 素 华 丽 简 单 复 杂 容 易 困 难 顺 利 曲 折 成 功 失 败 胜 利 进 步 退 步 提 高 降 低 增 加 减 少 扩 大 缩 小 加 快 减 慢 提 升 下 降 上 升 下 沉 前 进 后 退 左 转 右 转 分 开 合 并 打 开 关 闭 启 动 停 止 生 产 消 耗 创 造 破 坏 建 设 毁 灭 改 造 保 护 损 害 提 供 获 取 支 持 反 对 参 加 退 出 组 织 取 消 完 成 达 到 超 过 低 于 接 近 远 离 分 散 聚 集 连 接 断 开 牵 引 推 动 拉 动 举 起 放 下 扔 掉 捡 起 收 集 散 落 包 裹 拆 开 缝 合 切 割 拼 接 拆 卸 安 装 涂 抹 擦 拭 清 洗 冲 洗 浸 泡 晒 干 晾 干 烘 干 燃 烧 熄 灭 点 燃 熄 火 加 热 冷 却 融 化 凝 固 蒸 发 结 晶 溶 解 沉 淀 过 滤 净 化 浓 缩 稀 释 混 合 分 离 萃 取 提 纯 腐 蚀 防 腐 氧 化 还 原 催 化 聚 合 分 解 发 酵 酿 造 提 炼 蒸 馏 结 晶 过 滤 萃 取 混 合 分 离 溶 解 沉 淀 蒸 发 凝 固 融 化 气 化 升 华 凝 华 熔 化 沸 腾 液 化 固 化 燃 烧 爆 炸 腐 败 新 鲜 陈 旧 甜 味 苦 味 酸 味 辣 味 咸 味 鲜 味 香 味 臭 味 美 味 难 吃 好 吃 可 口 开 胃 厌 食 饥 饿 饱 腹 脱 水 补 水'.split('').filter(c => c.trim());

function genChars() {
    cleanLevels('zh', 'chars');
    // curated 优先
    const curated = CHARS_L01.map(([c, py, mm, ee]) => ({
        text: c, trad: trad(c), pinyin: py || py1(c), meaning: mm || meaningFor(c), emoji: ee || ''
    }));
    const extraCurated = CHARS_EXT.map(c => ({
        text: c, trad: trad(c), pinyin: py1(c), meaning: meaningFor(c), emoji: ''
    }));

    // 常用字表扩展（《现代汉语常用字表》3500 + makemeahanzi 释义/繁体）
    const sourced = loadCommonChars().map(c => ({
        text: c, trad: trad(c), pinyin: py1(c), meaning: meaningFor(c), emoji: ''
    }));

    const unique = dedupeBy(curated.concat(extraCurated, sourced), x => x.text)
        .filter(x => x.text && hasPinyin(x.text));

    // 不再固定 500/级，也不循环填充；按真实数量切分
    const PER = 200;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic: 'chars', level: lv,
            label: `学汉字 · L${lv}`, playType: 'single',
            items, targetCount: null
        });
        writeJSON(`zh/chars_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  chars L${lv}: ${out.items.length} 字`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

// ===== 词语 =====
const WORDS_POOL = [
    ['爸 爸','bà ba','father','👨'], ['妈 妈','mā ma','mother','👩'], ['爷 爷','yé ye','grandpa','👴'],
    ['奶 奶','nǎi nai','grandma','👵'], ['哥 哥','gē ge','older brother','👦'], ['姐 姐','jiě jie','older sister','👧'],
    ['弟 弟','dì dì','younger brother','🧒'], ['妹 妹','mèi mei','younger sister','👶'], ['叔 叔','shū shu','uncle','🧔'],
    ['阿 姨','ā yí','aunt','👩'], ['宝 宝','bǎo bǎo','baby','👶'], ['乖 乖','guāi guāi','good girl/boy','💝'],
    ['慢 慢','màn màn','slowly','🐢'], ['太 阳','tài yáng','sun','☀️'],
    ['月 亮','yuè liang','moon','🌙'], ['星 星','xīng xing','star','⭐'], ['云 朵','yún duǒ','cloud','☁️'],
    ['雨 水','yǔ shuǐ','rain','🌧️'], ['雪 花','xuě huā','snow','❄️'], ['风 儿','fēng ér','wind','🌬️'],
    ['花 朵','huā duǒ','flower','🌸'], ['草 儿','cǎo ér','grass','🌿'], ['河 水','hé shuǐ','river','🏞️'],
    ['大 海','dà hǎi','sea','🌊'], ['快 乐','kuài lè','happy','😄'], ['高 兴','gāo xìng','glad','🎉'],
    ['开 心','kāi xīn','joyful','😆'], ['难 过','nán guò','sad','😢'], ['伤 心','shāng xīn','heartbroken','💔'],
    ['生 气','shēng qì','angry','😠'], ['害 怕','hài pà','afraid','😱'], ['喜 欢','xǐ huān','like','😍'],
    ['早 上','zǎo shang','morning','🌅'], ['中 午','zhōng wǔ','noon','☀️'], ['下 午','xià wǔ','afternoon','🌤️'],
    ['晚 上','wǎn shang','evening','🌆'], ['夜 里','yè lǐ','night','🌙'], ['现 在','xiàn zài','now','⏰'],
    ['今 天','jīn tiān','today','📅'], ['昨 天','zuó tiān','yesterday','📆'], ['明 天','míng tiān','tomorrow','📆'],
    ['今 年','jīn nián','this year','📆'], ['去 年','qù nián','last year','📆'], ['明 年','míng nián','next year','📆'],
    ['星 期','xīng qī','week','📅'], ['一 起','yī qǐ','together','🤝'], ['大 家','dà jiā','everyone','👥'],
    ['自 己','zì jǐ','self','🪞'], ['别 人','bié rén','others','👤']
];

const WORDS_EXT = [
    ['祖 父','zǔ fù','grandfather','👴'], ['祖 母','zǔ mǔ','grandmother','👵'], ['外 公','wài gōng','maternal grandpa','👴'],
    ['外 婆','wài pó','maternal grandma','👵'], ['伯 伯','bó bó','elder uncle','🧔'], ['姑 姑','gū gū','aunt','👩'],
    ['舅 舅','jiù jiu','maternal uncle','🧔'], ['姨 妈','yí mā','maternal aunt','👩'], ['表 哥','biǎo gē','cousin','👦'],
    ['侄 子','zhí zi','nephew','👦'], ['孙 子','sūn zi','grandson','👦'], ['丈 夫','zhàng fu','husband','👨'],
    ['妻 子','qī zi','wife','👩'], ['哥 们','gē men','buddy','🤜'], ['姐 妹','jiě mèi','sisters','👭'],
    ['兄 弟','xiōng dì','brothers','👬'], ['老 师','lǎo shī','teacher','👩‍🏫'], ['学 生','xué shēng','student','🧑‍🎓'],
    ['校 长','xiào zhǎng','principal','👨‍🏫'], ['教 授','jiào shòu','professor','🧑‍🏫'], ['助 教','zhù jiào','TA','🧑‍🎓'],
    ['医 生','yī shēng','doctor','👨‍⚕️'], ['护 士','hù shi','nurse','👩‍⚕️'], ['病 人','bìng rén','patient','🤒'],
    ['警 察','jǐng chá','police','👮'], ['司 机','sī jī','driver','🚗'], ['工 人','gōng rén','worker','👷'],
    ['农 民','nóng mín','farmer','👨‍🌾'], ['渔 民','yú mín','fisherman','🎣'], ['军 人','jūn rén','soldier','🪖'],
    ['厨 师','chú shī','chef','👨‍🍳'], ['服 务 员','fú wù yuán','waiter','🧑‍💼'], ['演 员','yǎn yuán','actor','🎭'],
    ['歌 手','gē shǒu','singer','🎤'], ['舞 蹈 家','wǔ dǎo jiā','dancer','💃'], ['画 家','huà jiā','painter','🎨'],
    ['作 家','zuò jiā','writer','✍️'], ['诗 人','shī rén','poet','📜'], ['记 者','jì zhě','journalist','📰'],
    ['摄 影 师','shè yǐng shī','photographer','📷'], ['律 师','lǜ shī','lawyer','⚖️'], ['会 计','kuài jì','accountant','💰'],
    ['经 理','jīng lǐ','manager','👔'], ['老 板','lǎo bǎn','boss','💼'], ['员 工','yuán gōng','employee','👷'],
    ['客 户','kè hù','client','🤝'], ['伙 伴','huǒ bàn','partner','🤝'], ['邻 居','lín jū','neighbor','🏠'],
    ['亲 戚','qīn qi','relative','👨‍👩‍👧'], ['朋 友','péng you','friend','🤝'], ['同 事','tóng shì','colleague','👥'],
    ['陌 生 人','mò shēng rén','stranger','👤'], ['志 愿 者','zhì yuàn zhě','volunteer','❤️'],
    ['科 学 家','kē xué jiā','scientist','🧪'], ['工 程 师','gōng chéng shī','engineer','⚙️'],
    ['设 计 师','shè jì shī','designer','💡'], ['程 序 员','chéng xù yuán','programmer','💻'],
    ['运 动 员','yùn dòng yuán','athlete','🏃'], ['教 练','jiào liàn','coach','🏆'], ['裁 判','cái pàn','referee','📣'],
    ['主 席','zhǔ xí','chairman','🎖️'], ['市 长','shì zhǎng','mayor','🏙️'], ['平 民','píng mín','commoner','👥'],
    ['贵 族','guì zú','noble','👑'], ['皇 帝','huáng dì','emperor','👑'], ['皇 后','huáng hòu','empress','👸'],
    ['王 子','wáng zǐ','prince','🤴'], ['公 主','gōng zhǔ','princess','👸'], ['英 雄','yīng xióng','hero','🦸'],
    ['精 灵','jīng líng','elf','🧚'], ['仙 女','xiān nǚ','fairy','🧚‍♀️'], ['科 幻','kē huàn','sci-fi','🚀'],
    ['历 史','lì shǐ','history','📜'], ['哲 学','zhé xué','philosophy','🤔'], ['文 学','wén xué','literature','📚'],
    ['艺 术','yì shù','art','🎨'], ['音 乐','yīn yuè','music','🎵'], ['舞 蹈','wǔ dǎo','dance','💃'],
    ['美 术','měi shù','fine arts','🖼️'], ['戏 剧','xì jù','drama','🎭'], ['电 影','diàn yǐng','movie','🎬'],
    ['电 视','diàn shì','television','📺'], ['广 播','guǎng bō','radio','📻'], ['报 纸','bào zhǐ','newspaper','📰'],
    ['杂 志','zá zhì','magazine','📖'], ['图 书','tú shū','book','📚'], ['信 件','xìn jiàn','letter','✉️'],
    ['包 裹','bāo guǒ','parcel','📦'], ['快 递','kuài dì','express delivery','📮'], ['邮 局','yóu jú','post office','📮'],
    ['银 行','yín háng','bank','🏦'], ['医 院','yī yuàn','hospital','🏥'], ['药 店','yào diàn','pharmacy','💊'],
    ['超 市','chāo shì','supermarket','🛒'], ['商 店','shāng diàn','shop','🏪'], ['饭 店','fàn diàn','restaurant','🍽️'],
    ['酒 店','jiǔ diàn','hotel','🏨'], ['宾 馆','bīn guǎn','hotel','🏨'], ['旅 社','lǚ shè','inn','🏠'],
    ['公 园','gōng yuán','park','🌳'], ['动 物 园','dòng wù yuán','zoo','🐼'], ['植 物 园','zhí wù yuán','botanical garden','🌿'],
    ['博 物 馆','bó wù guǎn','museum','🏛️'], ['图 书 馆','tú shū guǎn','library','📚'], ['体 育 馆','tǐ yù guǎn','gym','🏟️'],
    ['商 场','shāng chǎng','mall','🛍️'], ['广 场','guǎng chǎng','square','🏙️'], ['街 道','jiē dào','street','🛣️'],
    ['高 速 公 路','gāo sù gōng lù','highway','🛣️'], ['铁 路','tiě lù','railway','🛤️'], ['火 车 站','huǒ chē zhàn','train station','🚂'],
    ['飞 机 场','fēi jī chǎng','airport','✈️'], ['港 口','gǎng kǒu','port','⚓'], ['车 站','chē zhàn','station','🚏'],
    ['公 交 车','gōng jiāo chē','bus','🚌'], ['地 铁','dì tiě','subway','🚇'], ['出 租 车','chū zū chē','taxi','🚕'],
    ['自 行 车','zì xíng chē','bicycle','🚲'], ['摩 托 车','mó tuō chē','motorcycle','🏍️'], ['卡 车','kǎ chē','truck','🚚'],
    ['渡 轮','dù lún','ferry','⛴️'], ['直 升 机','zhí shēng jī','helicopter','🚁'], ['火 箭','huǒ jiàn','rocket','🚀'],
    ['卫 星','wèi xīng','satellite','🛰️'], ['空 间 站','kōng jiān zhàn','space station','🛰️'],
    ['老 虎','lǎo hǔ','tiger','🐯'], ['狮 子','shī zi','lion','🦁'], ['熊','xióng','bear','🐻'],
    ['长 颈 鹿','cháng jǐng lù','giraffe','🦒'], ['斑 马','bān mǎ','zebra','🦓'], ['大 象','dà xiàng','elephant','🐘'],
    ['猩 猩','xīng xīng','gorilla','🦍'], ['袋 鼠','dài shǔ','kangaroo','🦘'], ['考 拉','kǎo lā','koala','🐨'],
    ['熊 猫','xióng māo','panda','🐼'], ['骆 驼','luò tuo','camel','🐪'], ['鸵 鸟','tuó niǎo','ostrich','🦃'],
    ['孔雀','kǒng què','peacock','🦚'], ['鹰','yīng','eagle','🦅'], ['猫 头 鹰','māo tóu yīng','owl','🦉'],
    ['企 鹅','qǐ é','penguin','🐧'], ['海 豹','hǎi bào','seal','🦭'], ['海 豚','hǎi tún','dolphin','🐬'],
    ['鲸 鱼','jīng yú','whale','🐳'], ['鲨 鱼','shā yú','shark','🦈'], ['章 鱼','zhāng yú','octopus','🐙'],
    ['乌 贼','wū zéi','squid','🦑'], ['蟹','xiè','crab','🦀'], ['虾','xiā','shrimp','🦐'],
    ['海 龟','hǎi guī','sea turtle','🐢'], ['变 色 龙','biàn sè lóng','chameleon','🦎'], ['鳄 鱼','è yú','crocodile','🐊'],
    ['蛇','shé','snake','🐍'], ['青 蛙','qīng wā','frog','🐸'], ['蟾 蜍','chán chú','toad','🐸'],
    ['蜻 蜓','qīng tíng','dragonfly','🦋'], ['蝴 蝶','hú dié','butterfly','🦋'], ['蜜 蜂','mì fēng','bee','🐝'],
    ['蚂 蚁','mǎ yǐ','ant','🐜'], ['瓢 虫','piáo chóng','ladybug','🐞'], ['萤 火 虫','yíng huǒ chóng','firefly','✨'],
    ['蜘 蛛','zhī zhū','spider','🕷️'], ['蝙 蝠','biān fú','bat','🦇'], ['刺 猬','cì wei','hedgehog','🦔'],
    ['松 鼠','sōng shǔ','squirrel','🐿️'], ['水 獭','shuǐ tǎ','otter','🦦'], ['河 狸','hé lí','beaver','🦫'],
    ['海 鸥','hǎi ōu','seagull','🕊️'], ['天 鹅','tiān é','swan','🦢'], ['仙 鹤','xiān hè','crane','🦩'],
    ['鹦 鹉','yīng wǔ','parrot','🦜'], ['啄 木 鸟','zhuó mù niǎo','woodpecker','🐦'], ['蜂 鸟','fēng niǎo','hummingbird','🐦'],
    ['山 雀','shān què','tit','🐦'], ['喜 鹊','xǐ què','magpie','🐦'], ['乌 鸦','wū yā','crow','🐦‍⬛'],
    ['麻 雀','má què','sparrow','🐦'], ['鸽 子','gē zi','pigeon','🕊️'], ['燕 子','yàn zi','swallow','🕊️'],
    ['黄 莺','huáng yīng','oriole','🐦'], ['夜 莺','yè yīng','nightingale','🐦'], ['百 灵','bǎi líng','lark','🐦'],
    ['画 眉','huà méi','thrush','🐦'], ['布 谷','bù gǔ','cuckoo','🕊️'], ['水 果','shuǐ guǒ','fruit','🍎'],
    ['蔬 菜','shū cài','vegetable','🥕'], ['谷 物','gǔ wù','grain','🌾'], ['肉 类','ròu lèi','meat','🥩'],
    ['奶 制 品','nǎi zhì pǐn','dairy','🥛'], ['豆 制 品','dòu zhì pǐn','soy products','🫘'],
    ['调 味 品','tiáo wèi pǐn','seasonings','🧂'], ['饮 料','yǐn liào','drink','🥤'], ['点 心','diǎn xīn','dim sum','🥟'],
    ['早 餐','zǎo cān','breakfast','🥞'], ['午 餐','wǔ cān','lunch','🍱'], ['晚 餐','wǎn cān','dinner','🍲'],
    ['宵 夜','xiāo yè','night snack','🌙'], ['茶 点','chá diǎn','tea snack','🍪'], ['零 食','líng shí','snack','🍬'],
    ['甜 品','tián pǐn','dessert','🍰'], ['汤','tāng','soup','🍲'], ['粥','zhōu','porridge','🥣'],
    ['饭','fàn','rice','🍚'], ['面','miàn','noodle','🍜'], ['包 子','bāo zi','steamed bun','🥟'],
    ['饺 子','jiǎo zi','dumpling','🥟'], ['馒 头','mán tou','steamed bread','🍞'], ['月 饼','yuè bǐng','mooncake','🥮'],
    ['粽 子','zòng zi','zongzi','🍙'], ['汤 圆','tāng yuán','tangyuan','🍡'], ['面 条','miàn tiáo','noodle','🍜'],
    ['饼 干','bǐng gān','cookie','🍪'], ['蛋 糕','dàn gāo','cake','🎂'], ['糖 果','táng guǒ','candy','🍬'],
    ['巧 克 力','qiǎo kè lì','chocolate','🍫'], ['冰 淇 淋','bīng qí lín','ice cream','🍦'], ['果 汁','guǒ zhī','juice','🧃'],
    ['啤 酒','pí jiǔ','beer','🍺'], ['红 酒','hóng jiǔ','red wine','🍷'], ['黄 酒','huáng jiǔ','rice wine','🍶'],
    ['白 酒','bái jiǔ','white liquor','🥃'], ['咖 啡','kā fēi','coffee','☕'], ['可 可','kě kě','cocoa','🍫'],
    ['豆 浆','dòu jiāng','soy milk','🥛'], ['奶 茶','nǎi chá','milk tea','🧋'], ['果 茶','guǒ chá','fruit tea','🧋'],
    ['泡 面','pào miàn','instant noodle','🍜'], ['汉 堡','hàn bǎo','hamburger','🍔'], ['薯 条','shǔ tiáo','fries','🍟'],
    ['鸡 翅','jī chì','chicken wing','🍗'], ['披 萨','pī sà','pizza','🍕'], ['三 明 治','sān míng zhì','sandwich','🥪'],
    ['热 狗','rè gǒu','hot dog','🌭'], ['炸 鸡','zhá jī','fried chicken','🍗'], ['寿 司','shòu sī','sushi','🍣'],
    ['拉 面','lā miàn','ramen','🍜'], ['寿 喜 烧','shòu xǐ shāo','sukiyaki','🍲']
];

// 不是稳定的词典词条：临时重叠、“的/是/有/着”等句法组合或数量短语。
// 注意：慢慢、常常、刚刚、纷纷、星星、爸爸等已经词汇化的重叠词不在此列。
const EXCLUDED_WORD_ENTRIES = new Set([
    '小小', '大大', '快快', '笑笑', '看看', '听听', '说说', '好好', '美美',
    '甜甜', '香香', '暖暖', '冷冷', '热热', '静静', '亮亮', '干干', '湿湿',
    '软软', '硬硬', '轻轻', '重重',
    '越来越', '也是', '有的', '正是', '不是', '还有', '是不是', '不得不',
    '中的', '得了', '有所', '有着', '一部分', '一方面', '一阵', '中国梦'
]);

function loadWordsL1() {
    const file = path.join(SRC, 'words_L01.tsv');
    return fs.readFileSync(file, 'utf-8').split(/\r?\n/)
        .filter(line => line.trim() && !line.startsWith('#'))
        .map(line => line.split('\t'))
        .filter(cols => cols[0] && cols[0].trim())
        .map(([text, pinyinText, meaning, emoji]) => {
            const word = text.trim();
            return {
                text: word,
                // 保留人工校正的轻声；缺失时再由 pinyin-pro 生成。
                pinyin: (pinyinText || '').trim() || py(word),
                meaning: (meaning || '').trim(),
                emoji: (emoji || '').trim()
            };
        });
}

function genWords() {
    cleanLevels('zh', 'words');
    const norm = (t) => String(t).replace(/\s+/g, '');
    const level1 = loadWordsL1();
    const curatedPool = level1.concat(WORDS_POOL.concat(WORDS_EXT)
        .map(([t, _py, m, e]) => ({ text: norm(t), pinyin: py(norm(t)), meaning: m || '', emoji: e || '' })));
    const curated = dedupeBy(
        curatedPool.filter(x => x.text && !EXCLUDED_WORD_ENTRIES.has(x.text)),
        x => x.text
    );

    // 现代汉语常用词表（第2版）扩展：2~4 字、全部常用字、按频序优先
    const sourced = [];
    try {
        const wf = path.join(SRC, 'chinese_words.txt');
        if (fs.existsSync(wf)) {
            const rows = fs.readFileSync(wf, 'utf-8').split(/\n/).slice(1)
                .map(line => line.split(/\t+/))
                .filter(cols => cols[0])
                .map(cols => ({ word: norm(cols[0]), freq: parseInt(cols[cols.length - 1], 10) || 99999 }))
                .filter(r => r.word.length >= 2 && r.word.length <= 4)
                .filter(r => !EXCLUDED_WORD_ENTRIES.has(r.word))
                .filter(r => !/[a-zA-Z0-9，。！？、；：""''（）()【】]/.test(r.word))
                .filter(r => [...r.word].every(ch => hasPinyin(ch)))
                .sort((a, b) => a.freq - b.freq);
            const seen = new Set();
            for (const r of rows) {
                if (seen.has(r.word)) continue; seen.add(r.word);
                sourced.push({ text: r.word, pinyin: py(r.word), meaning: '', emoji: '' });
                if (sourced.length >= 1200) break;
            }
        }
    } catch {}

    const unique = dedupeBy(curated.concat(sourced), x => x.text);
    const PER = 200;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic: 'words', level: lv,
            label: `学词语 · L${lv}`, playType: 'word',
            items, targetCount: null
        });
        writeJSON(`zh/words_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  words L${lv}: ${out.items.length} 条`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

// ===== 反义词 =====
const ANTONYMS_POOL = [
    ['大','dà','小','xiǎo',''], ['多','duō','少','shǎo','🔢'], ['上','shàng','下','xià','⬆️'], ['前','qián','后','hòu','➡️'],
    ['左','zuǒ','右','yòu','👈'], ['里','lǐ','外','wài','📦'], ['内','nèi','外','wài','📦'], ['东','dōng','西','xī','🗺️'],
    ['南','nán','北','běi','🧭'], ['高','gāo','低','dī','📏'], ['长','cháng','短','duǎn','📐'], ['深','shēn','浅','qiǎn','🌊'],
    ['重','zhòng','轻','qīng','⚖️'], ['厚','hòu','薄','báo','📚'], ['宽','kuān','窄','zhǎi','🛣️'], ['强','qiáng','弱','ruò','💪'],
    ['冷','lěng','热','rè','🥶'], ['干','gān','湿','shī','💧'], ['硬','yìng','软','ruǎn','🧸'], ['明','míng','暗','àn','💡'],
    ['新','xīn','旧','jiù','✨'], ['生','shēng','死','sǐ','💀'], ['真','zhēn','假','jiǎ','🎭'], ['是','shì','非','fēi','✔️'],
    ['善','shàn','恶','è','😇'], ['美','měi','丑','chǒu','😍'], ['好','hǎo','坏','huài','👍'], ['快','kuài','慢','màn','⚡'],
    ['早','zǎo','晚','wǎn','🌅'], ['先','xiān','后','hòu','⏰'], ['来','lái','去','qù','🚶'], ['进','jìn','出','chū','🚪'],
    ['开','kāi','关','guān','🔓'], ['始','shǐ','终','zhōng','▶️'], ['增','zēng','减','jiǎn','📈'], ['加','jiā','减','jiǎn','➕'],
    ['买','mǎi','卖','mài','💰'], ['赚','zhuàn','赔','péi','💹'], ['胜','shèng','败','bài','🏆'], ['输','shū','赢','yíng','💪'],
    ['笑','xiào','哭','kū','😄'], ['爱','ài','恨','hèn','❤️'], ['喜欢','xǐ huān','讨厌','tǎo yàn','😍'], ['高兴','gāo xìng','难过','nán guò','😄'],
    ['美丽','měi lì','丑陋','chǒu lòu','🌸'], ['温暖','wēn nuǎn','寒冷','hán lěng','🌞'], ['安静','ān jìng','吵闹','chǎo nào','🤫'], ['勇敢','yǒng gǎn','胆小','dǎn xiǎo','🦁'],
    ['勤奋','qín fèn','懒惰','lǎn duò','📖'], ['宽阔','kuān kuò','狭窄','xiá zhǎi','🛣️'], ['明亮','míng liàng','黑暗','hēi àn','💡'], ['昂贵','áng guì','便宜','pián yi','💰'],
    ['善良','shàn liáng','恶毒','è dú','😇'], ['聪明','cōng ming','愚蠢','yú chǔn','💡'], ['真诚','zhēn chéng','虚伪','xū wěi','🤝'], ['谦虚','qiān xū','骄傲','jiāo ào','🙏'],
    ['简单','jiǎn dān','复杂','fù zá','🧩'], ['容易','róng yì','困难','kùn nán','🎯'], ['成功','chéng gōng','失败','shī bài','🏆'], ['进步','jìn bù','退步','tuì bù','📈'],
    ['提高','tí gāo','降低','jiàng dī','📈'], ['增加','zēng jiā','减少','jiǎn shǎo','📈'], ['扩大','kuò dà','缩小','suō xiǎo','🔍'], ['上升','shàng shēng','下降','xià jiàng','📈']
];

// ===== 同义词 =====
const SYNONYMS_POOL = [
    ['大','dà','巨','jù','🐘'], ['小','xiǎo','微','wēi','🐜'], ['好','hǎo','佳','jiā','👍'], ['美','měi','丽','lì','😍'],
    ['快','kuài','速','sù','⚡'], ['走','zǒu','行','xíng','🚶'], ['看','kàn','望','wàng','👀'], ['说','shuō','讲','jiǎng','💬'],
    ['吃','chī','食','shí','🍴'], ['喝','hē','饮','yǐn','🥤'], ['学','xué','习','xí','📚'], ['做','zuò','干','gàn','🛠️'],
    ['买','mǎi','购','gòu','💰'], ['卖','mài','售','shòu','🛍️'], ['住','zhù','居','jū','🏠'], ['爱','ài','喜','xǐ','❤️'],
    ['怕','pà','惧','jù','😱'], ['选','xuǎn','择','zé','✅'], ['送','sòng','赠','zèng','🎁'], ['帮','bāng','助','zhù','🤝'],
    ['高兴','gāo xìng','快乐','kuài lè','😄'], ['美丽','měi lì','漂亮','piào liang','🌸'], ['快速','kuài sù','迅速','xùn sù','⚡'],
    ['害怕','hài pà','恐惧','kǒng jù','😱'], ['安静','ān jìng','宁静','níng jìng','🤫'], ['巨大','jù dà','庞大','páng dà','🐘'],
    ['聪明','cōng ming','机智','jī zhì','💡'], ['著名','zhù míng','有名','yǒu míng','⭐'], ['开始','kāi shǐ','启动','qǐ dòng','▶️'],
    ['结束','jié shù','终止','zhōng zhǐ','⏹️'], ['思考','sī kǎo','思索','sī suǒ','🤔'], ['观察','guān chá','查看','chá kàn','👀'],
    ['建造','jiàn zào','修建','xiū jiàn','🏗️'], ['破坏','pò huài','毁坏','huǐ huài','💥'], ['保护','bǎo hù','守护','shǒu hù','🛡️'],
    ['得到','dé dào','获得','huò dé','🎁'], ['失去','shī qù','丢失','diū shī','💔'], ['帮助','bāng zhù','协助','xié zhù','🤝'],
    ['喜欢','xǐ huān','爱好','ài hào','😍'], ['讨厌','tǎo yàn','厌恶','yàn wù','😒'], ['同意','tóng yì','赞成','zàn chéng','👍'],
    ['反对','fǎn duì','抵制','dǐ zhì','👎'], ['支持','zhī chí','拥护','yōng hù','✊'], ['打击','dǎ jī','攻击','gōng jī','🥊'],
    ['温暖','wēn nuǎn','暖和','nuǎn huo','🌞'], ['寒冷','hán lěng','冰凉','bīng liáng','❄️'], ['明亮','míng liàng','光亮','guāng liàng','💡'],
    ['黑暗','hēi àn','漆黑','qī hēi','🌑'], ['沉重','chén zhòng','繁重','fán zhòng','⚖️'], ['轻松','qīng sōng','轻快','qīng kuài','🪶']
];

function genPair(topic, pool, _perLevel, mode) {
    cleanLevels('zh', topic);
    const unique = dedupeBy(
        pool.map(([l, _lp, r, _rp, e]) => ({ left: l, leftPinyin: py(l), right: r, rightPinyin: py(r), emoji: e || '' })),
        x => `${x.left}|${x.right}`
    );
    const PER = 60;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic, level: lv,
            label: `${topic === 'antonyms' ? '学近反义词' : '学同义词'} · L${lv}`,
            playType: 'pair', extra: { mode },
            items, targetCount: null
        });
        writeJSON(`zh/${topic}_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  ${topic} L${lv}: ${out.items.length} 对`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

// ===== 成语 =====
const IDIOMS_POOL = [
    ['画蛇添足','huà shé tiān zú','画蛇多画脚','🐍'], ['守株待兔','shǒu zhū dài tù','守树等兔子','🐰'],
    ['井底之蛙','jǐng dǐ zhī wā','井底的青蛙','🐸'], ['亡羊补牢','wáng yáng bǔ láo','丢羊补羊圈','🐑'],
    ['掩耳盗铃','yǎn ěr dào líng','捂耳朵偷铃铛','🔔'], ['狐假虎威','hú jiǎ hǔ wēi','狐狸借老虎威风','🦊'],
    ['叶公好龙','yè gōng hào lóng','叶公喜欢龙','🐲'], ['自相矛盾','zì xiāng máo dùn','自己矛盾','🛡️'],
    ['刻舟求剑','kè zhōu qiú jiàn','刻船找剑','⚔️'], ['杯弓蛇影','bēi gōng shé yǐng','杯弓像蛇','🍷'],
    ['对牛弹琴','duì niú tán qín','对着牛弹琴','🐄'], ['熟能生巧','shú néng shēng qiǎo','熟练了就巧','🎯'],
    ['勤学苦练','qín xué kǔ liàn','勤劳学习苦练习','📖'], ['一心一意','yī xīn yī yì','专心','💖'],
    ['三心二意','sān xīn èr yì','不专心','💔'], ['五颜六色','wǔ yán liù sè','颜色很多','🌈'],
    ['七上八下','qī shàng bā xià','心里不安','🎢'], ['九牛一毛','jiǔ niú yī máo','很少一点','🐂'],
    ['一鸣惊人','yī míng jīng rén','一下子出名','🦅'], ['马到成功','mǎ dào chéng gōng','马上成功','🐎'],
    ['心想事成','xīn xiǎng shì chéng','想的都成','💫'], ['万事如意','wàn shì rú yì','一切都好','🎊'],
    ['一帆风顺','yī fān fēng shùn','一路顺利','⛵'], ['步步高升','bù bù gāo shēng','一步步升','🪜'],
    ['画龙点睛','huà lóng diǎn jīng','画龙点眼睛','🐲'], ['破釜沉舟','pò fǔ chén zhōu','砸锅沉船','⚔️'],
    ['背水一战','bèi shuǐ yī zhàn','背水打仗','🏞️'], ['卧薪尝胆','wò xīn cháng dǎn','睡柴尝胆','💪'],
    ['负荆请罪','fù jīng qǐng zuì','背柴请罪','🙏'], ['完璧归赵','wán bì guī zhào','完玉归赵','💎'],
    ['纸上谈兵','zhǐ shàng tán bīng','纸上谈兵','📜'], ['指鹿为马','zhǐ lù wéi mǎ','指鹿当马','🦌'],
    ['四面楚歌','sì miàn chǔ gē','四面楚歌','🎵'], ['草木皆兵','cǎo mù jiē bīng','草木都像兵','🌿'],
    ['狡兔三窟','jiǎo tù sān kū','狡猾兔子三窝','🐰'], ['兔死狐悲','tù sǐ hú bēi','兔死狐狸悲','🦊'],
    ['鹤立鸡群','hè lì jī qún','鹤在鸡群','🦩'], ['龙腾虎跃','lóng téng hǔ yuè','龙跳虎跃','🐲'],
    ['虎视眈眈','hǔ shì dān dān','虎眼看','🐯'], ['狼狈为奸','láng bèi wéi jiān','狼狈干坏事','🐺'],
    ['狐朋狗友','hú péng gǒu yǒu','狐狸朋友','🦊'], ['牛刀小试','niú dāo xiǎo shì','牛刀小用','🐂'],
    ['杀鸡取卵','shā jī qǔ luǎn','杀鸡取蛋','🐔'], ['鹤发童颜','hè fà tóng yán','白发年轻面','🦩'],
    ['虎背熊腰','hǔ bèi xióng yāo','虎背熊腰','🐻'], ['龙飞凤舞','lóng fēi fèng wǔ','龙飞凤舞','🐲'],
    ['鸡飞狗跳','jī fēi gǒu tiào','鸡飞狗跳','🐶'], ['闻鸡起舞','wén jī qǐ wǔ','听鸡起床练剑','🐔'],
    ['卧薪尝胆','wò xīn cháng dǎn','睡柴尝胆','💪'], ['四面楚歌','sì miàn chǔ gē','四面楚歌','🎵'],
    ['三顾茅庐','sān gù máo lú','三次拜访草庐','🏡'], ['望梅止渴','wàng méi zhǐ kě','望梅止渴','🍑'],
    ['画饼充饥','huà bǐng chōng jī','画饼充饥','🥞'], ['守株待兔','shǒu zhū dài tù','守树等兔子','🐰'],
    ['亡羊补牢','wáng yáng bǔ láo','丢羊补羊圈','🐑'], ['掩耳盗铃','yǎn ěr dào líng','捂耳朵偷铃铛','🔔'],
    ['叶公好龙','yè gōng hào lóng','叶公喜欢龙','🐲'], ['对牛弹琴','duì niú tán qín','对牛弹琴','🐄'],
    ['井底之蛙','jǐng dǐ zhī wā','井底的青蛙','🐸'], ['狐假虎威','hú jiǎ hǔ wēi','狐狸借虎威','🦊'],
    ['刻舟求剑','kè zhōu qiú jiàn','刻船找剑','⚔️'], ['杯弓蛇影','bēi gōng shé yǐng','杯弓蛇影','🍷'],
    ['自相矛盾','zì xiāng máo dùn','自己矛盾','🛡️'], ['熟能生巧','shú néng shēng qiǎo','熟练生巧','🎯'],
    ['聚精会神','jù jīng huì shén','集中精神','🎯'], ['专心致志','zhuān xīn zhì zhì','一心一意','💖'],
    ['三心二意','sān xīn èr yì','不专心','💔'], ['丢三落四','diū sān là sì','粗心大意','📚'],
    ['粗心大意','cū xīn dà yì','不仔细','🔍'], ['一丝不苟','yī sī bù gǒu','非常认真','📏'],
    ['持之以恒','chí zhī yǐ héng','坚持到底','🎯'], ['半途而废','bàn tú ér fèi','半途放弃','🚶'],
    ['勤学苦练','qín xué kǔ liàn','勤劳学习','📖'], ['废寝忘食','fèi qǐn wàng shí','忘了睡觉吃饭','🤰'],
    ['凿壁偷光','záo bì tōu guāng','凿墙借光','💡'], ['囊萤映雪','náng yíng yìng xuě','借萤雪光学习','✨'],
    ['悬梁刺股','xuán liáng cì gǔ','挂梁扎腿防困','🎯'], ['韦编三绝','wéi biān sān jué','书编断了三次','📜'],
    ['悬头刺股','xuán tóu cì gǔ','同悬梁刺股','🎯'], ['手不释卷','shǒu bù shì juàn','手里不放下书','📖']
];

// ===== 词句组合 =====
const PHRASES_POOL = [
    ['太阳出来了','tài yáng chū lái le','太阳☀️','☀️'], ['花儿开了','huā ér kāi le','花🌸','🌸'],
    ['小鸟飞了','xiǎo niǎo fēi le','鸟🐦','🐦'], ['下雨了','xià yǔ le','雨🌧️','🌧️'],
    ['下雪了','xià xuě le','雪❄️','❄️'], ['我是小学生','wǒ shì xiǎo xué shēng','我👦','👦'],
    ['我爱妈妈','wǒ ài mā ma','爱❤️','❤️'], ['我爱爸爸','wǒ ài bà ba','爱❤️','❤️'],
    ['好好学习','hǎo hǎo xué xí','学📚','📚'], ['天天向上','tiān tiān xiàng shàng','上⬆️','⬆️'],
    ['我喜欢吃苹果','wǒ xǐ huān chī píng guǒ','苹果🍎','🍎'], ['小猫在睡觉','xiǎo māo zài shuì jiào','猫🐱','🐱'],
    ['小狗跑很快','xiǎo gǒu pǎo hěn kuài','狗🐶','🐶'], ['大鱼在水里','dà yú zài shuǐ lǐ','鱼🐟','🐟'],
    ['月亮圆又圆','yuè liang yuán yòu yuán','月🌙','🌙'], ['星星眨眼睛','xīng xing zhǎ yǎn jing','星⭐','⭐'],
    ['我们是朋友','wǒ men shì péng you','友🤝','🤝'], ['老师真好','lǎo shī zhēn hǎo','师👩‍🏫','👩‍🏫'],
    ['校园真美丽','xiào yuán zhēn měi lì','校🏫','🏫'], ['春天来了','chūn tiān lái le','春🌱','🌱'],
    ['夏天很热','xià tiān hěn rè','夏🌞','🌞'], ['秋天丰收','qiū tiān fēng shōu','秋🍂','🍂'],
    ['冬天很冷','dōng tiān hěn lěng','冬⛄','⛄'], ['我长大了','wǒ zhǎng dà le','长📈','📈']
];

// ===== 中文数字（阿拉伯数字 0–9）=====
// word 为中文读法，供语音朗读使用；text 才是屏幕上的阿拉伯数字。
const ZH_NUMBERS_POOL = [
    ['0', 'líng', '零', 'zero',  '🐰'],
    ['1', 'yī',   '一', 'one',   '🐱'],
    ['2', 'èr',   '二', 'two',   '🐶'],
    ['3', 'sān',  '三', 'three', '🐼'],
    ['4', 'sì',   '四', 'four',  '🐨'],
    ['5', 'wǔ',   '五', 'five',  '🦊'],
    ['6', 'liù',  '六', 'six',   '🐯'],
    ['7', 'qī',   '七', 'seven', '🦁'],
    ['8', 'bā',   '八', 'eight', '🐷'],
    ['9', 'jiǔ',  '九', 'nine',  '🐸']
];

// ===== 英语单词 =====
const EN_WORDS_POOL = [
    ['cat','猫','🐱'], ['dog','狗','🐶'], ['bird','鸟','🐦'], ['fish','鱼','🐟'],
    ['pig','猪','🐷'], ['cow','牛','🐮'], ['duck','鸭子','🦆'], ['frog','青蛙','🐸'],
    ['apple','苹果','🍎'], ['banana','香蕉','🍌'], ['grape','葡萄','🍇'], ['pear','梨','🍐'],
    ['peach','桃子','🍑'], ['lemon','柠檬','🍋'], ['orange','橙子','🍊'], ['red','红色','🔴'],
    ['blue','蓝色','🔵'], ['green','绿色','🟢'], ['yellow','黄色','🟡'], ['pink','粉色','🌸'],
    ['black','黑色','⚫'], ['white','白色','⚪'], ['ball','球','⚽'], ['doll','娃娃','🎎'],
    ['book','书','📚'], ['pen','笔','🖊️'], ['bag','书包','🎒'], ['toy','玩具','🧸'],
    ['eye','眼睛','👁️'], ['ear','耳朵','👂'], ['nose','鼻子','👃'], ['hand','手','✋'],
    ['foot','脚','🦶'], ['mouth','嘴巴','👄'], ['dad','爸爸','👨'], ['mom','妈妈','👩'],
    ['baby','宝宝','👶'], ['grandpa','爷爷','👴'], ['grandma','奶奶','👵'], ['rice','米饭','🍚'],
    ['bread','面包','🍞'], ['milk','牛奶','🥛'], ['egg','鸡蛋','🥚'], ['one','一','1️⃣'],
    ['two','二','2️⃣'], ['three','三','3️⃣'], ['horse','马','🐴'], ['sheep','羊','🐑'],
    ['rabbit','兔子','🐰'], ['mouse','老鼠','🐭'], ['lion','狮子','🦁'], ['tiger','老虎','🐯'],
    ['bear','熊','🐻'], ['monkey','猴子','🐵'], ['snake','蛇','🐍'], ['turtle','乌龟','🐢'],
    ['eagle','鹰','🦅'], ['whale','鲸鱼','🐋'], ['zebra','斑马','🦓'], ['giraffe','长颈鹿','🦒'],
    ['panda','熊猫','🐼'], ['koala','考拉','🐨'], ['fox','狐狸','🦊'], ['wolf','狼','🐺'],
    ['deer','鹿','🦌'], ['owl','猫头鹰','🦉'], ['crow','乌鸦','🐦‍⬛'], ['sister','妹妹','👧'],
    ['brother','弟弟','👦'], ['uncle','叔叔','👨‍👦'], ['aunt','阿姨','👩‍👧'], ['friend','朋友','🤝'],
    ['teacher','老师','👩‍🏫'], ['doctor','医生','👨‍⚕️'], ['police','警察','👮'], ['driver','司机','🚗'],
    ['farmer','农民','👨‍🌾'], ['artist','艺术家','🎨'], ['singer','歌手','🎤'], ['player','玩家','🎮'],
    ['pizza','披萨','🍕'], ['burger','汉堡','🍔'], ['sandwich','三明治','🥪'], ['soup','汤','🍲'],
    ['noodle','面条','🍜'], ['cheese','奶酪','🧀'], ['coffee','咖啡','☕'], ['tea','茶','🍵'],
    ['water','水','💧'], ['juice','果汁','🧃'], ['icecream','冰淇淋','🍦'], ['candy','糖果','🍬'],
    ['cake','蛋糕','🍰'], ['cookie','饼干','🍪'], ['run','跑','🏃'], ['jump','跳','🤸'],
    ['swim','游泳','🏊'], ['fly','飞','✈️'], ['sing','唱歌','🎤'], ['dance','跳舞','💃'],
    ['draw','画','🎨'], ['write','写','✍️'], ['read','读','📖'], ['count','数','🔢'],
    ['help','帮助','🤝'], ['play','玩','🎮'], ['walk','走','🚶'], ['climb','爬','🧗'],
    ['open','开','🔓'], ['close','关','🔒'], ['big','大','🐘'], ['small','小','🐜'],
    ['happy','开心','😄'], ['sad','难过','😢'], ['fast','快','⚡'], ['slow','慢','🐢'],
    ['hot','热','🔥'], ['cold','冷','❄️'], ['good','好','👍'], ['bad','坏','👎'],
    ['new','新','✨'], ['old','旧','🏚️'], ['long','长','📏'], ['short','短','📏'],
    ['high','高','⬆️'], ['low','低','⬇️'], ['early','早','🌅'], ['late','晚','🌆'],
    ['right','右','👉'], ['left','左','👈'], ['mother','妈妈','👩'], ['father','爸爸','👨'],
    ['grandmother','奶奶','👵'], ['grandfather','爷爷','👴'], ['son','儿子','👦'],
    ['daughter','女儿','👧'], ['man','男人','👨'], ['woman','女人','👩'], ['boy','男孩','👦'],
    ['girl','女孩','👧'], ['people','人们','👥'], ['child','孩子','🧒'], ['children','孩子们','👨‍👩‍👧'],
    ['family','家庭','👨‍👩‍👧'], ['mother','妈妈','👩'], ['father','爸爸','👨']
];

// ===== 英语常用词：数字 / 星期 / 月份 =====
const EN_COMMON_POOL = [
    // Numbers 0–12
    ['zero','零','0️⃣'], ['one','一','1️⃣'], ['two','二','2️⃣'], ['three','三','3️⃣'],
    ['four','四','4️⃣'], ['five','五','5️⃣'], ['six','六','6️⃣'], ['seven','七','7️⃣'],
    ['eight','八','8️⃣'], ['nine','九','9️⃣'], ['ten','十','🔟'], ['eleven','十一','🔢'],
    ['twelve','十二','🕛'],
    // Weekdays
    ['Monday','星期一','📅'], ['Tuesday','星期二','📅'], ['Wednesday','星期三','📅'],
    ['Thursday','星期四','📅'], ['Friday','星期五','📅'], ['Saturday','星期六','📅'],
    ['Sunday','星期日','📅'],
    // Months
    ['January','一月','🗓️'], ['February','二月','🗓️'], ['March','三月','🗓️'],
    ['April','四月','🗓️'], ['May','五月','🗓️'], ['June','六月','🗓️'],
    ['July','七月','🗓️'], ['August','八月','🗓️'], ['September','九月','🗓️'],
    ['October','十月','🗓️'], ['November','十一月','🗓️'], ['December','十二月','🗓️'],
    // 时间常用词
    ['day','天','📆'], ['week','星期','📅'], ['month','月','🗓️'], ['year','年','🎊']
];

// ===== 英语句子 =====
const EN_SENTENCES_POOL = [
    ['Good morning','早上好','🌅'], ['Good night','晚安','🌙'], ['How are you','你好吗','🙋'],
    ['Thank you','谢谢你','🙏'], ['See you later','回头见','👋'], ['I love you','我爱你','❤️'],
    ['Nice to meet you','很高兴认识你','🤝'], ['Let us play','我们一起玩','⚽'], ['I am hungry','我饿了','🍎'],
    ['I am happy','我很开心','😄'], ['My name is Tom','我叫汤姆','🙋'], ['I am a student','我是学生','🎒'],
    ['Where is the bathroom','洗手间在哪','🚪'], ['How much is this','这个多少钱','💰'], ['I do not understand','我不明白','🤔'],
    ['Can you help me','能帮我吗','🤝'], ['Please wait','请等一下','⏰'], ['I am sorry','对不起','😔'],
    ['Excuse me','打扰一下','🙇'], ['No problem','没问题','👍'], ['Have a nice day','祝你愉快','🌞'],
    ['What time is it','几点了','⏰'], ['Where are you from','你从哪来','🗺️'], ['I am from China','我来自中国','🇨🇳'],
    ['Do you like apples','你喜欢苹果吗','🍎'], ['Yes I do','是的我喜欢','👍'], ['No I do not','不我不喜欢','👎'],
    ['I like cats','我喜欢猫','🐱'], ['She likes dogs','她喜欢狗','🐶'], ['He does not like fish','他不喜欢鱼','🐟'],
    ['What do you want','你想要什么','🤔'], ['I want water','我想要水','💧'], ['She wants milk','她想要牛奶','🥛'],
    ['They want cookies','他们想要饼干','🍪'], ['Please give me a book','请给我一本书','📚'], ['Can I have some juice','能给我点果汁吗','🧃'],
    ['There is a cat','有一只猫','🐱'], ['There are two dogs','有两只狗','🐶'], ['I have a sister','我有一个妹妹','👧'],
    ['She has three brothers','她有三个弟弟','👦'], ['Do you have a car','你有车吗','🚗'], ['Yes I have','是的我有','👍'],
    ['We have a house','我们有一栋房子','🏠'], ['They do not have pets','他们没有宠物','🐾']
];

function genIdioms() {
    cleanLevels('zh', 'idioms');
    // 儿童成语启蒙白名单：常见、好懂、四字；不再从完整成语库追加偏僻词。
    const kidIdioms = require('./kid-idioms.cjs').map(([text, meaning, emoji]) => ({
        text, pinyin: py(text), meaning: meaning || '', emoji: emoji || ''
    }));
    // 全部常用字可拼音，避免生僻字。
    const safe = kidIdioms.filter(x => [...x.text].every(ch => hasPinyin(ch)));
    const unique = dedupeBy(safe, x => x.text);
    const PER = 100;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic: 'idioms', level: lv,
            label: `学成语 · L${lv}`, playType: 'word',
            items, targetCount: null
        });
        writeJSON(`zh/idioms_L${String(lv).padStart(2, '0')}.json`, out);
        console.log(`  idioms L${lv}: ${out.items.length} 条`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

function genPhrases() {
    cleanLevels('zh', 'phrases');
    const unique = dedupeBy(
        PHRASES_POOL.map(([t, _py, m, e]) => ({ text: t, pinyin: py(t), meaning: m || '', emoji: e || '' })),
        x => x.text
    );
    const PER = 24;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic: 'phrases', level: lv,
            label: `词句组合 · L${lv}`, playType: 'phrase',
            items, targetCount: null
        });
        writeJSON(`zh/phrases_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  phrases L${lv}: ${out.items.length} 条`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

/** 三级：负十万到十万，含正负整数与小数 */
function buildWideRangeValues() {
    const values = new Set();
    for (let v = -100000; v <= 100000; v += 1000) values.add(String(v));
    [
        -99999, -98765, -54321, -45678, -12345, -9876, -5432, -1234, -999, -876,
        -543, -321, -123, -99, -87, -42, -37, -13, -7, -1,
        1, 7, 13, 37, 42, 87, 99, 123, 321, 543, 876, 999,
        1234, 5432, 9876, 12345, 45678, 54321, 98765, 99999
    ].forEach(v => values.add(String(v)));
    [
        -99999.99, -99999.9, -98765.43, -54321.09, -12345.67, -9876.54, -5432.1, -1234.56,
        -999.99, -876.54, -543.21, -123.45, -99.9, -54.32, -12.5, -3.14, -1.5, -0.5,
        0.5, 1.5, 3.14, 12.5, 54.32, 99.9, 123.45, 543.21, 876.54, 999.99,
        1234.56, 5432.1, 9876.54, 12345.67, 54321.09, 98765.43, 99999.9, 99999.99
    ].forEach(v => values.add(String(v)));
    for (let v = -95000; v <= 95000; v += 10000) values.add(String(v + 0.5));
    return Array.from(values).sort((a, b) => Number(a) - Number(b));
}

function genNumbers() {
    cleanLevels('zh', 'numbers');

    const fractions = [
        '1/2', '1/3', '2/3', '1/4', '3/4', '1/5', '2/5', '3/5', '4/5',
        '1/6', '5/6', '1/7', '2/7', '3/7', '4/7', '5/7', '6/7',
        '1/8', '3/8', '5/8', '7/8', '1/9', '2/9', '4/9', '5/9', '7/9', '8/9',
        '1/10', '3/10', '7/10', '9/10', '1/12', '5/12', '7/12', '11/12',
        '1/16', '3/16', '7/16', '15/16', '1/20', '9/20', '11/20', '19/20',
        '1/25', '4/25', '1/50', '7/50', '1/100', '37/100', '99/100'
    ];
    const percents = [
        '0%', '1%', '5%', '10%', '12.5%', '20%', '25%', '30%', '33%', '40%',
        '50%', '60%', '66%', '70%', '75%', '80%', '90%', '95%', '99%', '100%',
        '120%', '150%', '200%', '250%', '300%', '500%', '1000%',
        '0.5%', '2.5%', '7.5%', '15%', '35%', '45%', '55%', '65%', '85%',
        '110%', '175%', '225%', '400%'
    ];

    const levelDefs = [
        {
            name: '初级', anchor: '阿拉伯数字 0–9',
            items: ZH_NUMBERS_POOL.map(([text, pinyin, word, meaning, emoji]) => ({
                text, trad: text, pinyin, word, meaning, emoji
            }))
        },
        {
            name: '一级', anchor: '一百以内的整数',
            items: mathItems(Array.from({ length: 101 }, (_, i) => String(i)))
        },
        {
            name: '二级', anchor: '一千以内的整数',
            items: mathItems(Array.from({ length: 1001 }, (_, i) => String(i)))
        },
        {
            name: '三级', anchor: '负十万到十万 · 含正负小数',
            items: mathItems(buildWideRangeValues())
        },
        {
            name: '四级', anchor: '分数与百分数',
            items: mathItems(fractions.concat(percents))
        }
    ];

    levelDefs.forEach((def, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'zh', topic: 'numbers', level: lv,
            label: `学数字 · ${def.name}`, playType: 'single',
            extra: { levelName: def.name },
            items: def.items, targetCount: null
        });
        writeJSON(`zh/numbers_L${String(lv).padStart(2, '0')}.json`, out);
        console.log(`  numbers ${def.name}: ${out.items.length} 题`);
    });

    return {
        totalItems: levelDefs.reduce((sum, def) => sum + def.items.length, 0),
        totalLevels: levelDefs.length
    };
}

function genEnAlphabet() {
    // 先读现有 alphabet 保留 word/emoji，再 cleanLevels
    const preserved = {};
    const dir0 = path.join(DATA, 'en');
    if (fs.existsSync(dir0)) {
        for (const f of ['alphabet_L01.json', 'alphabet_L02.json', 'alphabet_L03.json']) {
            const p = path.join(dir0, f);
            if (!fs.existsSync(p)) continue;
            try {
                (JSON.parse(fs.readFileSync(p, 'utf-8')).items || []).forEach(it => {
                    const k = String(it.text || '').toUpperCase();
                    if (!k) return;
                    preserved[k] = preserved[k] || {};
                    if (it.word) preserved[k].word = it.word;
                    if (it.emoji) preserved[k].emoji = it.emoji;
                });
            } catch {}
        }
    }
    // data.js seed fallback
    try {
        const seedSrc = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf-8');
        const w = new Function('window', seedSrc + ';return window;')({});
        const seed = ((w.topicsByLanguage || {}).en || []).find(t => t.id === 'en-alphabet');
        (seed && seed.items || []).forEach(it => {
            const k = String(it.text || '').toUpperCase();
            if (!k) return; preserved[k] = preserved[k] || {};
            if (it.word) preserved[k].word = it.word;
            if (it.emoji) preserved[k].emoji = it.emoji;
        });
    } catch {}
    cleanLevels('en', 'alphabet');
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const items = letters.map(ch => ({
        text: ch, word: (preserved[ch] && preserved[ch].word) || '', emoji: (preserved[ch] && preserved[ch].emoji) || ''
    }));
    const defs = [
        { level: 1, label: '学字母 · 小写', caseMode: 'lowercase', anchor: '小写' },
        { level: 2, label: '学字母 · 大写', caseMode: 'uppercase', anchor: '大写' },
        { level: 3, label: '学字母 · 随机', caseMode: 'random', anchor: '随机' }
    ];
    defs.forEach(def => {
        writeJSON(`en/alphabet_L${String(def.level).padStart(2, '0')}.json`, {
            schema: 'v1', language: 'en', topic: 'alphabet', level: def.level,
            label: def.label, playType: 'single', caseMode: def.caseMode, items
        });
    });
    return { totalItems: letters.length * defs.length, totalLevels: defs.length };
}

function genEnWords() {
    cleanLevels('en', 'words');
    const unique = dedupeBy(EN_WORDS_POOL.map(([t, zh, e]) => ({ text: t, zh: zh || '', emoji: e || '' })), x => x.text);
    const PER = 36;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'en', topic: 'words', level: lv,
            label: `学单词 · L${lv}`, playType: 'word',
            items, targetCount: null
        });
        writeJSON(`en/words_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  en words L${lv}: ${out.items.length} 条`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

function genEnCommon() {
    cleanLevels('en', 'common');
    const unique = dedupeBy(EN_COMMON_POOL.map(([t, zh, e]) => ({ text: t, zh: zh || '', emoji: e || '' })), x => x.text);
    const PER = 100;
    const levels = chunk(unique, PER);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        const out = buildFile({
            language: 'en', topic: 'common', level: lv,
            label: `数字·星期·月份 · L${lv}`, playType: 'word',
            items, targetCount: null
        });
        writeJSON(`en/common_L${String(lv).padStart(2,'0')}.json`, out);
        console.log(`  en common L${lv}: ${out.items.length} 条`);
    });
    return { totalItems: unique.length, totalLevels: levels.length };
}

function genEnSentences() {
    cleanLevels('en', 'sentences');
    const unique = dedupeBy(EN_SENTENCES_POOL.map(([text, zh, emoji]) => ({ text, zh: zh || '', emoji: emoji || '' })), x => x.text);
    const PER = 50;
    const levels = chunk(unique, PER);
    for (let lv = 0; lv < levels.length; lv++) {
        const items = levels[lv];
        const out = buildFile({
            language: 'en', topic: 'sentences', level: lv + 1,
            label: `日常口语 · L${lv + 1}`, playType: 'sentence',
            extra: { playMode: 'static-order' },
            items, targetCount: null
        });
        writeJSON(`en/sentences_L${String(lv + 1).padStart(2,'0')}.json`, out);
        console.log(`  en sentences L${lv + 1}: ${out.items.length} 条`);
    }
    return { totalItems: unique.length, totalLevels: levels.length };
}

// ===== 主流程 =====
console.log('=== 开始生成 data/*.json ===\n');

console.log('[1/11] 汉字 chars'); genChars();
console.log();
console.log('[2/11] 词语 words'); genWords();
console.log();
console.log('[3/11] 反义词 antonyms'); genPair('antonyms', ANTONYMS_POOL, null, 'antonym');
console.log();
console.log('[4/11] 同义词 synonyms'); genPair('synonyms', SYNONYMS_POOL, null, 'synonym');
console.log();
console.log('[5/11] 成语 idioms'); genIdioms();
console.log();
console.log('[6/11] 词句组合 phrases'); genPhrases();
console.log();
console.log('[7/11] 学数字 zh numbers'); genNumbers();
console.log();
console.log('[8/11] 英语单词 en words'); genEnWords(); console.log('[8/11] 学字母 en alphabet'); genEnAlphabet();
console.log();
console.log('[9/11] 英语常用词 en common'); genEnCommon();
console.log();
console.log('[10/11] 英语句子 en sentences'); genEnSentences();
console.log();
console.log('[11/11] 古诗 poems'); genPoems();
console.log();


// ===== 古诗：合并去重（不重复填充） =====
function genPoems() {
    const pool = [];
    // 优先用 data.js 种子中的古诗（保持原始顺序），再合并已有分片
    try {
        const seedSrc = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf-8');
        const w = new Function('window', seedSrc + ';return window;')({});
        const seedPoems = ((w.topicsByLanguage || {}).zh || []).find(t => t.id === 'zh-poems');
        if (seedPoems && seedPoems.items) pool.push(...seedPoems.items);
    } catch (e) {}
    const dir = path.join(DATA, 'zh');
    if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
            if (f.startsWith('poems_L') && f.endsWith('.json')) {
                try { pool.push(...(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')).items || [])); } catch {}
            }
        }
    }
    const unique = dedupeBy(pool, x => x.title || x.text);
    cleanLevels('zh', 'poems');
    const PER = 50;
    const levels = chunk(unique, PER);
    if (levels.length === 0) levels.push([]);
    levels.forEach((items, idx) => {
        const lv = idx + 1;
        writeJSON(`zh/poems_L${String(lv).padStart(2, '0')}.json`, buildFile({
            language: 'zh', topic: 'poems', level: lv, label: `学古诗 · L${lv}`,
            playType: 'phrase', extra: { playMode: 'static-order' }, items, targetCount: null
        }));
    });
    console.log(`  poems: ${unique.length} 首`);
    return { totalItems: unique.length, totalLevels: levels.length };
}

// ===== 拼词语 word-pairs：先从词语生成，再注册进 manifest =====
try {
    require('./gen-word-pairs.cjs').genWordPairs();
} catch (e) {
    console.warn('⚠️ word-pairs 生成失败', e && e.message);
}

// ===== 英语对话 dialogues：独立分级文件，每级一组生活场景 =====
try {
    require('./gen-dialogues.cjs');
} catch (e) {
    console.warn('⚠️ dialogues 生成失败', e && e.message);
}

// ===== 重建 manifest：count/totalLevels 以真实文件为准，补 id + pinyin/alphabet levels =====
function canonicalId(lang, key) { return `${lang}-${key}`; }

function rebuildManifest() {
    const file = path.join(DATA, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'));
    for (const [lang, langObj] of Object.entries(manifest.languages || {})) {
        for (const [key, topic] of Object.entries(langObj.topics || {})) {
            const dir = path.join(DATA, lang);
            const files = fs.existsSync(dir)
                ? fs.readdirSync(dir).filter(f => f.startsWith(key + '_L') && f.endsWith('.json')).sort()
                : [];
            const oldAnchors = new Map((topic.levels || []).map(l => [l.level, l.anchor]));
            const oldNames = new Map((topic.levels || []).map(l => [l.level, l.name]));
            const levels = files.map((f, i) => {
                const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
                const level = (d.level != null) ? d.level : (i + 1);
                const entry = {
                    level,
                    file: `${lang}/${f}`,
                    count: (d.items || []).length,
                    anchor: oldAnchors.get(level) || d.anchor || `L${level}`
                };
                const name = oldNames.get(level) || d.levelName;
                if (name) entry.name = name;
                return entry;
            });
            topic.id = canonicalId(lang, key);
            topic.levels = levels;
            topic.totalLevels = levels.length;
            topic.totalItems = levels.reduce((a, l) => a + l.count, 0);
            delete topic.note;
        }
    }
    manifest.generatedAt = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
    return manifest;
}

const manifest = rebuildManifest();

// ===== 校验：文件存在 + 数量一致 + 拼音无 '*' + 不重复填充 =====
let mismatch = 0;
for (const [lang, langObj] of Object.entries(manifest.languages)) {
    for (const [topic, topicObj] of Object.entries(langObj.topics)) {
        for (const lv of (topicObj.levels || [])) {
            const full = path.join(DATA, lv.file);
            if (!fs.existsSync(full)) { console.log(`❌ 缺失: ${lv.file}`); mismatch++; continue; }
            const data = JSON.parse(fs.readFileSync(full, 'utf-8'));
            if ((data.items || []).length !== lv.count) { console.log(`⚠️ 数量不符: ${lv.file}`); mismatch++; }
            const seen = new Set();
            const checkDup = !topic.includes('poems');
            for (const it of (data.items || [])) {
                const k = it.text || `${it.left}|${it.right}` || it.title;
                if (checkDup && seen.has(k)) { console.log(`⚠️ 重复: ${lv.file} ${k}`); mismatch++; }
                seen.add(k);
                if (it.pinyin && String(it.pinyin).includes('*')) { console.log(`❌ 无效拼音: ${lv.file} ${k}`); mismatch++; }
            }
        }
    }
}

const zhCount = fs.readdirSync(path.join(DATA, 'zh')).filter(f => f.endsWith('.json')).length;
const enCount = fs.readdirSync(path.join(DATA, 'en')).filter(f => f.endsWith('.json')).length;
console.log(`\n文件统计：zh=${zhCount}, en=${enCount}, manifest=1`);
if (mismatch === 0) console.log('✅ 所有文件数量/拼音/去重校验通过');
else console.log(`❌ 共 ${mismatch} 处不一致`);


// ===== 生成完整简→繁映射 js/trad-map.js（运行时繁体用，不依赖浏览器端 OpenCC） =====
(function buildTradMap() {
    const map = {};
    const addStr = (str) => {
        for (const ch of String(str || '')) {
            if (!ch.trim()) continue;
            const t = trad(ch);
            if (t && t !== ch && !map[ch]) map[ch] = t;
        }
    };
    // 常用字表 + makemeahanzi 字符 + 课程数据
    for (const c of loadCommonChars()) addStr(c);
    for (const c of mmah().keys()) addStr(c);
    const scan = (obj) => {
        if (!obj) return;
        if (typeof obj === 'string') return addStr(obj);
        if (Array.isArray(obj)) return obj.forEach(scan);
        if (typeof obj === 'object') return Object.values(obj).forEach(scan);
    };
    for (const lang of ['zh']) {
        const dir = path.join(DATA, lang);
        if (!fs.existsSync(dir)) continue;
        for (const f of fs.readdirSync(dir)) {
            if (!f.endsWith('.json')) continue;
            try { scan(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')).items); } catch {}
        }
    }
    const jsFile = path.join(ROOT, 'js', 'trad-map.js');
    fs.writeFileSync(jsFile,
        '// 自动生成：scripts/generate-data.cjs — 完整简→繁映射（离线繁体用）\n' +
        'window.TRAD_FULL = ' + JSON.stringify(map) + ';\n', 'utf-8');
    console.log(`\n繁体映射：${Object.keys(map).length} 字 -> js/trad-map.js`);
})();
