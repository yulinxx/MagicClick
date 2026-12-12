// ====== modes.js — 数据驱动的游戏模式管理（v2.7 玩法重构）======
// 三种模式，语义清晰、互相独立：
//   find  找一找：字母 / 单词 / 汉字 / 词语 —— 点与目标相同的飞行物
//   build 拼一拼：成语 / 短句 —— 按顺序点出目标字（纯语音出题）
//   match 配一配：反义词 / 同义词 —— 点出配对的那个字
// 每个模式只负责：出什么(pickSpawn)、怎么显示(getDisplayText)、对错判定(handleClick)、飞走处理(handleMissed)
// 计分/特效/语音统一由 utilsGame + game 处理，避免重复逻辑

(function () {
    'use strict';

    App.register('modes', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');

        const MODES = {};

        function coreGameplay() {
            return (typeof window !== 'undefined') ? window.__gameplayCore : null;
        }

        function capability(namespace, id) {
            const mode = exports.getMode(id);
            return (mode && mode[namespace]) || {};
        }
        exports.getCapability = capability;

        // ====== 反向注册槽：modes 不再主动 App.get 实现方，
        // 由 utilsGame / dialogue / staticModes 在自己工厂末尾把能力"挂进来"。
        // 这样 modes 变成纯枚举/注册表，出边归零。
        let _buildCorrect = null;
        let _buildWrong = null;
        let _dialogueResolver = null;
        let _staticResolver = null;

        /** utilsGame 注册拼一拼答对/答错的 handler（替代 buildCorrectVerdict/buildWrongVerdict 里的 App.get） */
        exports.registerBuildHandlers = function ({ buildCorrect, buildWrong }) {
            if (typeof buildCorrect === 'function') _buildCorrect = buildCorrect;
            if (typeof buildWrong === 'function') _buildWrong = buildWrong;
        };
        /** dialogue 注册 getMode（替代 resolveMode 里的 App.get('dialogue').getMode） */
        exports.registerDialogueResolver = function (fn) {
            if (typeof fn === 'function') _dialogueResolver = fn;
        };
        /** staticModes 注册 resolve（替代 resolveMode 里的 App.get('staticModes').resolve） */
        exports.registerStaticResolver = function (fn) {
            if (typeof fn === 'function') _staticResolver = fn;
        };

        /** 拼音对齐：空格分隔拼音与汉字逐字对齐，返回 char→pinyin 数组 */
        function charPinyins(text, pinyin) {
            const t = (text || '').trim();
            if (!t) return [];
            const chars = Array.from(t);
            const raw = (pinyin || '').trim();
            if (!raw) return chars.map(() => '');
            const parts = raw.split(/\s+/).filter(Boolean);
            if (parts.length === chars.length) return parts;
            const out = [];
            for (let i = 0; i < chars.length; i++) out.push(parts[i] || '');
            return out;
        }
        // 静态拖拽排序需要把整句拼音对齐到 token（与拼一拼共用同一套规则）
        exports.alignPinyins = charPinyins;

        /** 学词语整词出卡；其余中文主题（汉字/成语/古诗）仍按字拆 */
        function isWordTopic() {
            const t = state.get('currentTopic');
            return !!(t && t.id === 'zh-words');
        }

        /**
         * 英文复合词的词块切分点：值为相对原词的字符下标数组。
         * 像 Goodbye 这种「写成一个词、念起来是两个词」的日常口语，必须按有意义的
         * 词块拆（Good | bye），绝不能逐字母出现。新增词条只需登记切分点，未登记
         * 的无空格英文词整词一块（如 Hello），同样不逐字母。
         */
        const EN_COMPOUND_CUTS = {
            'goodbye': [4]   // Good | bye
        };

        /** 英文无空格词 → 词块；未登记复合词时整词一块，绝不逐字母 */
        function splitEnglishChunks(word) {
            const raw = String(word == null ? '' : word);
            const cuts = EN_COMPOUND_CUTS[raw.toLowerCase()];
            if (!cuts || !cuts.length) return [raw];
            const parts = [];
            let prev = 0;
            for (const cut of cuts) {
                if (cut > prev && cut < raw.length) { parts.push(raw.slice(prev, cut)); prev = cut; }
            }
            if (prev < raw.length) parts.push(raw.slice(prev));
            return parts.length ? parts : [raw];
        }
        exports.splitEnglishChunks = splitEnglishChunks;

        /** 动态拼句切分：英文按词/词块（绝不逐字母），中文按字 */
        function splitBuildTokens(text) {
            const s = String(text == null ? '' : text).trim();
            if (!s) return [];
            if (/\s/.test(s)) return s.split(/\s+/).filter(Boolean);
            if (state.get('language') === 'en') return splitEnglishChunks(s);
            return Array.from(s);
        }
        exports.splitBuildTokens = splitBuildTokens;

        /** token 与拼音对齐：按字切分时沿用逐字拼音；按词切分（英文）时拼音留空 */
        function tokenPinyins(text, pinyin, tokens) {
            const chars = Array.from(String(text == null ? '' : text));
            if (tokens.length === chars.length) return charPinyins(text, pinyin);
            return tokens.map(() => '');
        }

        /**
         * 动态拼句的分句定义：
         * - 古诗（items 带 lines）：按句推进，每句单独拼，避免整首诗一次拼完；
         * - 其余内容：整体视为一句（中文按字、英文按词）。
         */
        function buildLineDefs(target, display) {
            if (!(target && Array.isArray(target.lines) && target.lines.length)) {
                const tokens = isWordTopic() ? [String(display || '')] : splitBuildTokens(display);
                return [{
                    text: String(display || ''),
                    tokens,
                    pinyins: isWordTopic()
                        ? [String((target && target.pinyin) || '').trim()]
                        : tokenPinyins(display, target && target.pinyin, tokens)
                }];
            }
            const parts = String(display || '').split(/[。！？\n]+/).map(s => s.trim()).filter(Boolean);
            return target.lines.map((rawLine, i) => {
                const text = parts[i] || String(rawLine || '').trim();
                const tokens = Array.from(text);
                const py = Array.isArray(target.pinyins) ? (target.pinyins[i] || '') : '';
                return { text, tokens, pinyins: charPinyins(text, py) };
            });
        }

        // ===== 显示形态的唯一入口 =====
        // 每道题一个序号：同一题内题面、泡泡、dataset 复用同一份随机结果，换题才重新随机。
        let _displaySeq = 0;
        const _displayCache = new Map();

        // 简→繁字符表：只覆盖题库实际用到的字；整串一次性转换，绝不按字随机
        const TRAD_CHARS = {
            '万': '萬', '丑': '醜', '丽': '麗', '举': '舉', '乐': '樂', '习': '習', '乡': '鄉',
            '书': '書', '买': '買', '们': '們', '伞': '傘', '儿': '兒', '兴': '興', '净': '淨',
            '剑': '劍', '卖': '賣', '叶': '葉', '后': '後', '园': '園', '圆': '圓', '坏': '壞',
            '声': '聲', '处': '處', '头': '頭', '奋': '奮', '妈': '媽', '学': '學', '宁': '寧',
            '宽': '寬', '对': '對', '师': '師', '帮': '幫', '旧': '舊', '机': '機', '欢': '歡',
            '湿': '濕', '爱': '愛', '爷': '爺', '狭': '狹', '猫': '貓', '画': '畫', '盗': '盜',
            '笔': '筆', '红': '紅', '练': '練', '绿': '綠', '聪': '聰', '肮': '骯', '胆': '膽',
            '脏': '髒', '苹': '蘋', '补': '補', '觉': '覺', '讲': '講', '说': '說', '购': '購',
            '贵': '貴', '赠': '贈', '车': '車', '软': '軟', '轻': '輕', '过': '過', '选': '選',
            '里': '裡', '铃': '鈴', '铅': '鉛', '长': '長', '闹': '鬧', '闻': '聞', '阔': '闊',
            '阳': '陽', '难': '難', '静': '靜', '项': '項', '顺': '順', '颜': '顏', '风': '風',
            '飞': '飛', '饮': '飲', '马': '馬', '鱼': '魚', '鸟': '鳥', '鸣': '鳴', '鹅': '鵝',
            '龙': '龍', '干': '乾', '开': '開', '门': '門', '见': '見', '读': '讀', '写': '寫',
            '听': '聽', '义': '義', '词': '詞'
        };
        // 合并自动生成的完整简→繁映射（js/trad-map.js）
        if (typeof window !== 'undefined' && window.TRAD_FULL) {
            Object.assign(TRAD_CHARS, window.TRAD_FULL);
        }
        // 一词多形的歧义词：整词优先，避免"干净→乾净"这类半繁半简
        const TRAD_WORDS = {
            '干净': '乾淨',
            '面包': '麵包',
            '面条': '麵條'
        };
        // 显式同义/别名（不模糊猜测）。默认「人家」≠「家人」；需要别名时在此声明
        const ALIASES = (typeof window !== 'undefined' && window.JUDGE_ALIASES) ? window.JUDGE_ALIASES : {};
        function applyAlias(text) {
            const t = String(text == null ? '' : text);
            return ALIASES[t] || t;
        }
        // 同字不同义：按主题消歧
        const TRAD_TOPIC_WORDS = {
            'zh-antonyms': { '干': '乾' },
            'zh-synonyms': { '干': '幹' }
        };

        /** 本题是否显示繁体：完全由简繁开关决定（关闭即简体，不再随机混入） */
        function questionTrad() {
            return !!state.get('tradMode');
        }

        /** 整串简→繁（题级决策，不做逐字随机） */
        function toTraditional(text, item) {
            const src = String(text == null ? '' : text);
            // 仅信任与原文不同的 trad（新数据用 opencc 生成；旧数据 trad==text 时不可信）
            if (item && item.trad && item.trad !== src) return item.trad;
            if (TRAD_WORDS[src]) return TRAD_WORDS[src];
            const topicId = (state.get('currentTopic') || {}).id;
            const perTopic = TRAD_TOPIC_WORDS[topicId];
            if (perTopic && perTopic[src]) return perTopic[src];
            return Array.from(src).map(ch => TRAD_CHARS[ch] || ch).join('');
        }

        /**
         * 显示形态唯一入口（每题一次决策 + 稳定缓存）：
         * - 英文：字母每题随机大小写，单词全小写；
         * - 中文：开关打开恒繁体，关闭恒简体；
         * - 同一题的题面 / 泡泡 / dataset / 槽位都复用同一份结果。
         */
        /** 学字母 `en-alphabet` 三级：1=小写，2=大写，3=随机；不改变发音。 */
        function alphabetCasePolicy(topic) {
            const t = topic || {};
            const id = String((state.get('currentLevelId') || ''));
            const explicit = String(t.caseMode || t.levelCase || t.levelName || '');
            if (t.random || /-lv0-random$/i.test(id) || /随机|random/i.test(explicit)) return 'random';
            const m = id.match(/-lv(\d+)$/i);
            const n = m ? (parseInt(m[1], 10) || 1)
                : (Number(t.manifestLevel || t.difficulty || t.level || 1) || 1);
            if (n >= 3 || /小写.*大写|大写.*小写|random|随机/i.test(explicit)) return n >= 3 ? 'random' : (n === 2 ? 'uppercase' : 'lowercase');
            if (n === 2 || /uppercase|upper|大写/i.test(explicit)) return 'uppercase';
            return 'lowercase';
        }

        function displayTextFor(item) {
            if (!item) return '';
            const topic = state.get('currentTopic') || {};
            const text = item.text || '';
            if (state.get('language') === 'zh') {
                if (!questionTrad()) return text;
                const key = `${_displaySeq}:trad:${text}`;
                if (!_displayCache.has(key)) _displayCache.set(key, toTraditional(text, item));
                return _displayCache.get(key);
            }
            if (state.get('language') !== 'en') return text;

            const isAlphabet = topic.id === 'en-alphabet'
                || (topic.type === 'single' && String(item.text || '').length === 1);
            // 只有"学单词"主题收敛为全小写；星期 / 月份等其它英文内容保留原大小写
            if (topic.id === 'en-words') return String(text).toLowerCase();
            if (!isAlphabet) return text;

            // `en-alphabet` `en-alphabet-lv1` 小写 / `-lv2` 大写 / `-lv3` 随机
            const alphabetOnly = topic.id === 'en-alphabet' || topic.key === 'alphabet';
            const policy = alphabetOnly ? alphabetCasePolicy(topic) : 'random';
            const key = `${_displaySeq}:${policy}:${item.text || ''}`;
            if (!_displayCache.has(key)) {
                let shown;
                if (policy === 'lowercase') shown = String(text).toLowerCase();
                else if (policy === 'uppercase') shown = String(text).toUpperCase();
                else shown = utils.randomizeCase(text);
                _displayCache.set(key, shown);
            }
            return _displayCache.get(key);
        }
        exports.displayTextFor = displayTextFor;
        exports.alphabetCasePolicy = alphabetCasePolicy;
        // 静态点选 / 编排等既有调用点统一委托到同一个入口
        exports.findDisplayText = displayTextFor;

        /** 是否为英语字母题：字母数据里的 Apple/Bear 等例词只用于卡片装饰，不参与朗读。 */
        function isAlphabetItem(item) {
            const topic = state.get('currentTopic') || {};
            const raw = String((item && item.text) || '');
            return topic.id === 'en-alphabet'
                || topic.key === 'alphabet'
                || (topic.type === 'single' && /^[A-Za-z]$/.test(raw));
        }
        exports.isAlphabetItem = isAlphabetItem;

        /**
         * 朗读文本：学字母只返回「字母本身」，绝不返回 item.word（Apple / Bear 等例词）。
         * 屏幕可以是大写（大写/随机等级），但交给 TTS 的一律是小写字母：
         * 系统 TTS 会把单独的大写字母念成 "capital A"，孩子只需要听到字母名。
         */
        function speakTextFor(item, displayText) {
            const lang = state.get('language');
            const raw = String((item && item.text) || '');
            const shown = String(displayText == null ? raw : displayText);
            if (lang === 'en') {
                if (isAlphabetItem(item) && /^[A-Za-z]$/.test(shown)) return shown.toLowerCase();
                return raw;
            }
            // 学拼音：按标准拼音来拼读——读拼音本身，不读示例汉字
            const topic = state.get('currentTopic') || {};
            if (topic.id === 'zh-pinyin' || topic.key === 'pinyin') return raw.trim().toLowerCase();
            // 学汉字读原字本身；屏幕可以显示繁体，但本地录音按原题字匹配。
            if (topic.id === 'zh-chars' || topic.key === 'chars') return raw.trim();
            return (item && item.word) ? item.word : shown;
        }
        exports.speakTextFor = speakTextFor;
        /** 供配对/排序等内部构造题目时复用同一个题级形态决策 */
        exports.toTraditional = function (text, item) { return toTraditional(text, item); };
        /**
         * 判定用归一化：把两边都归到繁体再比较。
         * 动态玩法不再换题清屏，屏上会同时存在新旧两种形态的泡泡；
         * 归一化后判定与形态无关，避免"看着点对了却判错"。
         */
        function judgeText(text) { return toTraditional(text); }
        exports.judgeText = judgeText;
        /** 本题是否使用繁体（诊断/测试用） */
        exports.isTraditionalQuestion = questionTrad;
        /** 诊断：返回文本中仍是简体（有繁体映射）的字，用于检测繁简混排 */
        exports.tradResidue = function (text) {
            return Array.from(String(text == null ? '' : text)).filter(ch =>
                Object.prototype.hasOwnProperty.call(TRAD_CHARS, ch)
            );
        };

        /**
         * 同屏文本的归一化集合：生成端去重时跨繁简也只出一份。
         * 只统计真正落在视口里的泡泡——飘出屏幕的旧泡泡不能再挡住补发。
         * 可见性判定由 screenProbe 统一负责。
         */
        function onScreenNormalized() {
            return App.get('screenProbe').visibleTexts(judgeText);
        }

        // =============== find：找一找（默认模式）===============
        MODES.find = {
            id: 'find',
            label: '找一找',
            presentation: { hideLabel: true },
            detect() { return true; },
            init(target, topic) {
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() {
                const target = state.get('currentTarget');
                const topic = state.get('currentTopic');
                const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
                if (core && typeof core.pickFindSpawn === 'function') {
                    const rawScreen = (App.get('screenProbe') && typeof App.get('screenProbe').visibleTexts === 'function')
                        ? App.get('screenProbe').visibleTexts((v) => v)
                        : [];
                    const screen = Array.isArray(rawScreen) ? rawScreen : Array.from(rawScreen || []);
                    const res = core.pickFindSpawn({
                        target,
                        topic,
                        screenTexts: screen,
                        missCount: state.get('targetSpawnMiss') || 0,
                        displayText: (item) => displayTextFor(item)
                    });
                    state.set('targetSpawnMiss', res.missCount || 0);
                    return res.item || null;
                }
                if (!target || !topic) return null;
                const screen = onScreenNormalized();
                const targetShown = screen.has(judgeText(displayTextFor(target)));
                const miss = state.get('targetSpawnMiss') || 0;
                // 目标必须始终可找到：不在屏上就立刻补目标（严格去重，同词跨繁简也只出一份）
                if (!targetShown) {
                    state.set('targetSpawnMiss', 0);
                    return target;
                }
                // 干扰项排除屏上已有文本：同屏同词最多一份，同时保证干扰词多样性
                const pool = (topic.items || []).filter(i =>
                    i.text !== target.text && !screen.has(judgeText(displayTextFor(i)))
                );
                if (pool.length > 0) {
                    state.set('targetSpawnMiss', miss + 1);
                    return utils.randPick(pool);
                }
                // 同主题可选干扰词已用尽：宁可本拍不出，也不复制同一个词填充
                return null;
            },
            getDisplayText(item) {
                return displayTextFor(item);
            },
            shouldSkipEmoji() { return false; },
            applyItemMetadata() {},
            handleClick(el, item, displayText) {
                const target = state.get('currentTarget');
                if (!target) return exports.verdict(exports.VERDICT.IGNORE);
                const targetText = displayTextFor(target);
                const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
                if (core && typeof core.judgeFindAnswer === 'function') {
                    const r = core.judgeFindAnswer({
                        target,
                        targetDisplayText: targetText,
                        clickedDisplayText: displayText
                    });
                    return exports.verdict(r.outcome === 'correct' ? exports.VERDICT.CORRECT : exports.VERDICT.WRONG);
                }
                // 英文忽略大小写；中文跨繁简先归一再比较（不清屏后屏上会存在旧形态）
                const hit = judgeText(displayText).toLowerCase() === judgeText(targetText).toLowerCase();
                return exports.verdict(hit ? exports.VERDICT.CORRECT : exports.VERDICT.WRONG);
            },
            handleMissed(el, item) {
                const target = state.get('currentTarget');
                if (target && item.text === target.text && !el.classList.contains('already-clicked')) {
                    state.set('wrongAttempts', state.get('wrongAttempts') + 1);
                    state.set('targetSpawnMiss', 1);   // 下一轮优先补刷目标
                }
            }
        };

        // ====== 判定结果构造（玩法内核专用）======
        // 拼一拼的“答对”不是一次计分：整句拼完才结算，所以走 utilsGame 的专属流程。
        function buildCorrectVerdict() {
            return exports.verdict(exports.VERDICT.CORRECT, {
                handler: typeof _buildCorrect === 'function'
                    ? (el) => _buildCorrect(el)
                    : (el) => { /* registration pending */ }
            });
        }
        // 拼一拼点错：计入主动点错（由 game 层统一计数），并由 utilsGame 做温和提示（不归零进度）。
        function buildWrongVerdict() {
            return exports.verdict(exports.VERDICT.WRONG, {
                handler: typeof _buildWrong === 'function'
                    ? (el) => _buildWrong(el)
                    : (el) => { /* registration pending */ }
            });
        }

        // =============== build：拼一拼（成语 / 短句 — 按顺序点字）===============
        MODES.build = {
            id: 'build',
            label: '听一听，拼一拼',
            presentation: { label: '🧩 听一听，拼一拼：', hint: '🧩 拼一拼 · 按顺序点出', hintRoot: 'phrase-source' },
            speech: { strategy: 'idiom', beforeNext: 'idiom' },
            layout: { fit: 'none', hintRelayout: 'build' },
            spawn: { cardSize: 'large', staggerMs: 480, maxOnScreen: 4, noEmoji: true, requestRefill: true },
            detect(topic) {
                if (!topic) return false;
                // 英文：单词整词点击（find），句子按词拆开拼（动态呈现方式）
                if (state.get('language') === 'en') return topic.type === 'sentence';
                if (topic.type === 'phrase') return true;
                // 年级词池按难度排序后首词可能是单字；批内有多字词就按拼句处理
                if (topic.type === 'word' && topic.items && Array.isArray(topic.items)
                    && topic.items.some(it => String(it.text || '').length >= 2)) return true;
                return false;
            },
            init(target, topic) {
                // 本题显示形态（简/繁）先定一次，槽位、需求字、干扰字全部用同一形态
                const display = displayTextFor(target);
                const lines = buildLineDefs(target, display);
                const first = lines[0] || { tokens: [], pinyins: [], text: '' };
                state.set('buildLines', lines);
                state.set('buildLineIdx', 0);
                state.set('phraseChars', first.tokens.slice());
                state.set('phraseNextIdx', 0);
                state.set('phrasePinyins', first.pinyins.slice());
                // 干扰字：从同主题其它词里收集，并带上拼音；排除本条（含整首诗）出现的字，避免"看起来也是本句字"的干扰
                const map = new Map();
                const inPhrase = new Set();
                lines.forEach(l => l.tokens.forEach(t => inPhrase.add(t)));
                ((topic && topic.items) || state.get('currentTopic').items || []).forEach(it => {
                    if (it.text === target.text) return;
                    const dtext = displayTextFor(it);
                    const ts = isWordTopic() ? [dtext] : splitBuildTokens(dtext);
                    const pys = isWordTopic()
                        ? [String(it.pinyin || '').trim()]
                        : tokenPinyins(dtext, it.pinyin, ts);
                    ts.forEach((c, i) => {
                        if (inPhrase.has(c)) return;     // 本句已有的字不作干扰
                        if (!map.has(c)) map.set(c, pys[i] || '');
                    });
                });
                state.set('phraseDistractors', Array.from(map, ([text, pinyin]) => ({ text, pinyin })));
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() {
                const chars = state.get('phraseChars');
                if (!chars || chars.length === 0) return null;
                const nextIdx = state.get('phraseNextIdx');
                // 整句已完成：等待下一题，不再生成字符
                if (nextIdx >= chars.length) return null;
                const screen = onScreenNormalized();
                // 正确项缺场时交给 pickBatch 成批补发，绝不单独补出正确项
                if (!screen.has(judgeText(chars[nextIdx]))) return null;
                // 正确项已在场：只出"屏上没有的干扰字"，避免"见新就点"必中
                const fresh = (state.get('phraseDistractors') || [])
                    .filter(dc => !screen.has(judgeText(dc.text)));
                if (fresh.length === 0) return null;
                const dc = utils.randPick(fresh);
                return { text: dc.text, pinyin: dc.pinyin || '', _isBuildChar: false };
            },
            /**
             * 成批补发：当前需要的 token 缺场时，一次出「1 个正确 + 2~3 个干扰」，
             * 顺序洗牌、落点与出生进度随机——正确项不会固定在第一个/最边/最新位置。
             */
            pickBatch() {
                const chars = state.get('phraseChars');
                if (!chars || chars.length === 0) return null;
                const nextIdx = state.get('phraseNextIdx');
                if (nextIdx >= chars.length) return null;
                const screen = onScreenNormalized();
                if (screen.has(judgeText(chars[nextIdx]))) return null;   // 已有正确项，不补批
                const pinyins = state.get('phrasePinyins') || [];
                const need = {
                    text: chars[nextIdx],
                    pinyin: pinyins[nextIdx] || '',
                    _isBuildChar: true,
                    _isNeed: true
                };
                const needKey = judgeText(chars[nextIdx]);
                const decoys = [];
                const seen = new Set([needKey]);
                // 干扰优先用其它题的字符
                (state.get('phraseDistractors') || []).forEach(dc => {
                    const key = judgeText(dc.text);
                    if (seen.has(key) || screen.has(key)) return;
                    seen.add(key);
                    decoys.push({ text: dc.text, pinyin: dc.pinyin || '', _isBuildChar: false });
                });
                // 干扰不足时，用本句其它 token 兜底（它们此刻点错、后续仍会用上）
                if (decoys.length < 1) {
                    chars.forEach((c, i) => {
                        if (i === nextIdx) return;
                        const key = judgeText(c);
                        if (seen.has(key) || screen.has(key)) return;
                        seen.add(key);
                        decoys.push({ text: c, pinyin: pinyins[i] || '', _isBuildChar: false });
                    });
                }
                utils.shuffle(decoys);
                const decoyCount = Math.min(decoys.length, 2 + (Math.random() < 0.5 ? 1 : 0));
                const batch = [need].concat(decoys.slice(0, decoyCount));
                utils.shuffle(batch);
                return batch;
            },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji(item) { return item._isBuildChar !== undefined; },
            applyItemMetadata(el, item) {
                if (item._isBuildChar !== undefined) {
                    el.dataset.isBuildChar = 'true';
                    el.dataset.isNeed = item._isNeed ? 'true' : 'false';
                }
            },
            handleClick(el, item, displayText) {
                const chars = state.get('phraseChars');
                const nextIdx = state.get('phraseNextIdx');
                if (!chars || nextIdx >= chars.length) return buildWrongVerdict();
                // 跨繁简归一后比较：旧形态泡泡点中当前 token 也算对
                return judgeText(displayText) === judgeText(chars[nextIdx])
                    ? buildCorrectVerdict()
                    : buildWrongVerdict();
            },
            handleMissed(el, item) {
                const chars = state.get('phraseChars');
                const nextIdx = state.get('phraseNextIdx');
                if (!chars || nextIdx >= chars.length) return;
                // 当前需要的字飞走了：不归零进度，只记失误 + 让下一轮强制补刷
                if (item && judgeText(displayTextFor(item)) === judgeText(chars[nextIdx])) {
                    state.set('wrongAttempts', state.get('wrongAttempts') + 1);
                    state.set('streak', 0);
                    state.set('targetSpawnMiss', 1);
                }
            }
        };

        // =============== match：配一配（反义词 / 同义词）===============
        MODES.match = {
            id: 'match',
            label: '找出配对的字',
            spawn: { cardSize: 'large', staggerMs: 480, maxOnScreen: 4, noEmoji: true },
            detect(topic) { return topic && topic.type === 'pair'; },
            init(target, topic) {
                // 明确告诉孩子是"反义词"还是"同义词"
                const relation = (topic && topic.mode === 'synonym') ? 'synonym' : 'antonym';
                state.set('pairRelation', relation);
                // 先按本题形态转换两端，题面/答案/泡泡共用同一份结果
                const left = displayTextFor({ text: target.left });
                const right = displayTextFor({ text: target.right });
                if (Math.random() < 0.5) {
                    state.set('pairPromptChar', left);
                    state.set('pairPromptPinyin', target.leftPinyin || '');
                    state.set('pairAnswerChar', right);
                    state.set('pairAnswerPinyin', target.rightPinyin || '');
                } else {
                    state.set('pairPromptChar', right);
                    state.set('pairPromptPinyin', target.rightPinyin || '');
                    state.set('pairAnswerChar', left);
                    state.set('pairAnswerPinyin', target.leftPinyin || '');
                }
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() {
                const answer = state.get('pairAnswerChar');
                const prompt = state.get('pairPromptChar');
                if (!answer) return null;
                const miss = state.get('targetSpawnMiss') || 0;
                const answerItem = {
                    text: answer,
                    pinyin: state.get('pairAnswerPinyin') || '',
                    _isPairChar: true,
                    _isAnswer: true
                };
                // 答案必须始终可找到：不在屏上就立刻补答案（屏上已有则不重复注入）
                const screen = onScreenNormalized();
                const answerShown = screen.has(judgeText(answer));
                if (!answerShown) {
                    state.set('targetSpawnMiss', 0);
                    return answerItem;
                }
                const map = new Map();
                (state.get('currentTopic').items || []).forEach(p => {
                    [[p.left, p.leftPinyin], [p.right, p.rightPinyin]].forEach(([c, py]) => {
                        if (!c) return;
                        const shown = displayTextFor({ text: c });
                        const key = judgeText(shown);
                        if (key === judgeText(prompt) || key === judgeText(answer) || map.has(key)) return;
                        map.set(key, { text: c, shown, pinyin: py || '' });
                    });
                });
                const dc = Array.from(map.values());
                if (dc.length > 0) {
                    // 干扰项质量（单字/多字词对通用）：
                    // 1) 不与题面或答案共享任何字，避免"看字猜义"以及近义歧义
                    // 2) 优先与答案等长的候选，避免"一个字 vs 两个字"一眼就能排除
                    // 3) 排除屏上已有文本：同屏同词最多一份
                    const avoid = new Set(Array.from(String(prompt || '') + String(answer)));
                    const clean = dc.filter(c => !Array.from(c.shown).some(ch => avoid.has(ch)));
                    const base = clean.length > 0 ? clean : dc;
                    const fresh = base.filter(c => !screen.has(judgeText(c.shown)));
                    if (fresh.length > 0) {
                        const ansLen = Array.from(answer).length;
                        const minGap = Math.min(...fresh.map(c => Math.abs(Array.from(c.shown).length - ansLen)));
                        const nearest = fresh.filter(c => Math.abs(Array.from(c.shown).length - ansLen) === minGap);
                        state.set('targetSpawnMiss', miss + 1);
                        const ch = utils.randPick(nearest);
                        return { text: ch.text, pinyin: ch.pinyin || '', _isPairChar: true, _isAnswer: false };
                    }
                }
                // 干扰词都已上屏：本拍不出（严格去重，宁可少一份也不复制）
                return null;
            },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji(item) { return item._isPairChar !== undefined; },
            applyItemMetadata(el, item) {
                if (item._isPairChar) {
                    el.dataset.isPairChar = 'true';
                    el.dataset.isAnswer = item._isAnswer ? 'true' : 'false';
                    // 多字词对：在窄屏 / 放大字号下整卡收一档，避免两字卡超出屏幕
                    if (Array.from(item.text || '').length >= 2) {
                        const label = el.querySelector && el.querySelector('.flying-label');
                        if (label) {
                            label.classList.add('pair-multi-char');
                            label.style.fontSize = 'calc(clamp(2.5rem,7vw,4rem) * var(--font-scale) * var(--bubble-text-scale,1) * 0.6)';
                            label.style.whiteSpace = 'nowrap';
                            label.style.maxWidth = '86vw';
                        }
                    }
                }
            },
            handleClick(el, item, displayText) {
                // 跨繁简归一：配对答案按当前题形态生成，旧形态泡泡同样可判对
                return judgeText(displayText) === judgeText(state.get('pairAnswerChar'))
                    ? exports.verdict(exports.VERDICT.CORRECT)
                    : exports.verdict(exports.VERDICT.WRONG);
            },
            handleMissed(el, item) {
                if (item._isPairChar && item._isAnswer) {
                    state.set('wrongAttempts', state.get('wrongAttempts') + 1);
                    state.set('streak', 0);
                    state.set('targetSpawnMiss', 1);
                }
            }
        };

        // =============== pair-word：拼词语（拆开组合）===============
        // **只提示一个字/词**，从多个选项里选出另外能正确组合成完整词语的**一个或两个字/词**。
        //   两字词（N=2）：提示 1，选另 1；
        //   三字词（N=3）：提示 1，**按顺序**选另 2。
        // 中文字（`字`）拆成单个汉字；英文复合词拆成英文词。干扰项绝不能与已选部分凑成别的词。
        // 跨繁简 + 大小写归一（judgeText）。判定：选中最后一个待选 → CORRECT；
        //   选中中间一个（还剩一个）→ PARTIAL（无加分无扣分，继续选下一个）；点错 → WRONG。
        MODES['pair-word'] = {
            id: 'pair-word',
            label: '拼词语',
            runner(topic, currentState) { return currentState.get('playStyle') === 'static' ? 'static' : 'dynamic'; },
            presentation: { persistentHint: true },
            speech: { strategy: 'word' },
            spawn: { noEmoji: true },
            detect() { return false; },
            init(target, topic) {
                const items = (topic && topic.items) || [];
                const parts = partsOf(target);                 // 完整词语拆成 N 个部分（2 或 3）
                const partPy = partPinyinsOf(target, parts);    // 每部分拼音（中文）
                const n = parts.length;
                // **只提示一个字**：随机选一个位置作为题面，其余按顺序作为待选
                const hintIndex = n > 0 ? Math.floor(Math.random() * n) : 0;
                const answerQueue = [];
                for (let i = 0; i < n; i++) {
                    if (i === hintIndex) continue;
                    answerQueue.push({ text: parts[i], pinyin: partPy[i] || '', index: i });
                }
                const prompt = parts[hintIndex] || '';
                const promptPinyin = partPy[hintIndex] || '';
                // 保留旧的“出第一个/出第二个”方向语义（N=2 时）
                const direction = n === 2 ? (hintIndex === 0 ? 'forward' : 'backward') : 'hint-one';
                // N=2 兼容：单个答案字段（旧 UI/逻辑）
                const firstAnswer = answerQueue[0] || { text: '', pinyin: '' };

                state.set('pairWordDirection', direction);
                state.set('pairWordHintIndex', hintIndex);
                state.set('pairWordParts', parts);
                state.set('pairWordNeedCount', answerQueue.length);       // 还需选 1 或 2
                state.set('pairWordAnswerQueue', answerQueue);
                state.set('pairWordPicked', 0);                          // 已选对的个数
                state.set('pairWordPrompt', prompt);
                state.set('pairWordPromptPinyin', promptPinyin);
                state.set('pairWordAnswer', firstAnswer.text);
                state.set('pairWordAnswerPinyin', firstAnswer.pinyin || '');
                state.set('pairWordText', displayTextFor(target) || String((target && target.text) || ''));
                // 朗读/录音按原题 key；屏幕仍按题级简繁形态显示。
                state.set('pairWordSpeakText', String((target && target.text) || '').trim() || displayTextFor(target));
                state.set('pairWordDistractors', buildPairWordDistractors(target, topic, items, parts, hintIndex, prompt));
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() {
                const queue = state.get('pairWordAnswerQueue') || [];
                const picked = state.get('pairWordPicked') || 0;
                const prompt = state.get('pairWordPrompt');
                if (picked >= queue.length) return null;                 // 已选齐
                const need = queue[picked];
                const answer = need.text;
                if (!answer) return null;
                const miss = state.get('targetSpawnMiss') || 0;
                const screen = onScreenNormalized();
                const answerItem = { text: answer, pinyin: need.pinyin || '', _isPairChar: true, _isAnswer: true };
                // 当前需要的字必须始终可找到：不在屏上就立刻补发（已在场则不重复注入）
                if (!screen.has(judgeText(answer))) { state.set('targetSpawnMiss', 0); return answerItem; }
                // 干扰项：不与题面/已选/未选凑成别的词、不重复、屏上已有的不再出
                const blockedKeys = new Set([judgeText(prompt || '')]);
                (state.get('pairWordParts') || []).forEach(t => blockedKeys.add(judgeText(t)));
                queue.forEach(t => blockedKeys.add(judgeText(t.text)));
                const fresh = (state.get('pairWordDistractors') || []).filter(d => {
                    const key = judgeText(d.text);
                    return key && !blockedKeys.has(key) && !screen.has(key);
                });
                if (fresh.length > 0) {
                    state.set('targetSpawnMiss', miss + 1);
                    const ch = utils.randPick(fresh);
                    return { text: ch.text, pinyin: ch.pinyin || '', _isPairChar: true, _isAnswer: false };
                }
                return null;
            },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji() { return true; },
            applyItemMetadata(el, item) {
                if (item._isPairChar) {
                    el.dataset.isPairChar = 'true';
                    el.dataset.isAnswer = item._isAnswer ? 'true' : 'false';
                }
            },
            /**
             * 静态拼词语：一次铺出“1 个当前待选 + 安全干扰项”。
             * `pairWordDistractors` 已排除自身 / 题面 / 能凑成别的词的部分；
             * 这里再次过滤屏上已有项，并保证每批只有一个正确选择。
             */
            pickBatch() {
                const queue = state.get('pairWordAnswerQueue') || [];
                const picked = state.get('pairWordPicked') || 0;
                if (picked >= queue.length) return null;
                const need = queue[picked];
                if (!need || !need.text) return null;
                const prompt = state.get('pairWordPrompt');
                const answerItem = { text: need.text, pinyin: need.pinyin || '', _isPairChar: true, _isAnswer: true };
                const knownKeys = new Set([judgeText(prompt || '')]);
                (state.get('pairWordParts') || []).forEach(t => knownKeys.add(judgeText(t)));
                queue.forEach(t => knownKeys.add(judgeText(t.text)));
                const screen = onScreenNormalized();
                const fresh = (state.get('pairWordDistractors') || []).filter(d => {
                    const key = judgeText(d.text);
                    return key && !knownKeys.has(key) && !screen.has(key);
                });
                utils.shuffle(fresh);
                const decoys = fresh.slice(0, 2 + (Math.random() < 0.5 ? 1 : 0));
                const batch = [answerItem].concat(decoys.map(d => ({
                    text: d.text, pinyin: d.pinyin || '', _isPairChar: true, _isAnswer: false
                })));
                utils.shuffle(batch);
                return batch;
            },
            handleClick(el, item, displayText) {
                const queue = state.get('pairWordAnswerQueue') || [];
                const picked = state.get('pairWordPicked') || 0;
                if (picked >= queue.length) return exports.verdict(exports.VERDICT.WRONG);
                const need = queue[picked];
                const clicked = judgeText(displayText);
                const needKey = judgeText(need.text);
                if (clicked !== needKey) return exports.verdict(exports.VERDICT.WRONG);   // 点错
                // 选中正确的一个
                const nowPicked = picked + 1;
                state.set('pairWordPicked', nowPicked);
                // N=2 兼容答案字段 + 当前“下一个需要的”
                const next = queue[nowPicked];
                state.set('pairWordAnswer', next ? next.text : need.text);
                state.set('pairWordAnswerPinyin', next ? (next.pinyin || '') : (need.pinyin || ''));
                if (nowPicked >= queue.length) return exports.verdict(exports.VERDICT.CORRECT);   // 选齐 → 完成
                return exports.verdict(exports.VERDICT.PARTIAL);   // 选中一个，还剩一个
            },
            handleMissed(el, item) {
                if (item && item._isPairChar && item._isAnswer) {
                    state.set('wrongAttempts', state.get('wrongAttempts') + 1);
                    state.set('streak', 0);
                    state.set('targetSpawnMiss', 1);
                }
            }
        };

        /** 词语拆成 N 个部分（2 或 3；中文按字，英文按词）。优先 `parts`，兜底 `left/right`/`mid`，最后按语言切 `text`。 */
        function partsOf(target) {
            const lang = state.get('language');
            const t = target || {};
            const norm = (x) => displayTextFor({ text: String(x == null ? '' : x).trim() });
            if (Array.isArray(t.parts) && t.parts.length >= 2) {
                return t.parts.map(p => norm((p && p.text) != null ? p.text : p));
            }
            if (t.left != null && t.right != null && String(t.left) !== '' && String(t.right) !== '') {
                const arr = [norm(t.left)];
                if (t.mid != null && String(t.mid) !== '') arr.push(norm(t.mid));
                arr.push(norm(t.right));
                return arr;
            }
            const text = String(t.text || '').trim();
            if (!text) return [];
            if (lang === 'zh') return Array.from(text).map(ch => norm(ch));        // 中文按字
            if (/\s/.test(text)) return text.split(/\s+/).filter(Boolean).map(norm); // 英文多词
            return [norm(text)];
        }

        /** 每部分拼音（中文）。`partPinyins` > `parts[].pinyin` > `left/mid/rightPinyin` > 整词拼音对齐。 */
        function partPinyinsOf(target, parts) {
            const t = target || {};
            const n = parts.length;
            if (Array.isArray(t.partPinyins) && t.partPinyins.length === n) return t.partPinyins.map(x => x || '');
            if (Array.isArray(t.parts) && t.parts.length === n && t.parts.every(p => p && typeof p === 'object')) {
                return t.parts.map(p => (p.pinyin || p.py || '') || '');
            }
            const arr = new Array(n).fill('');
            if (n === 2) {
                if (t.leftPinyin) arr[0] = t.leftPinyin;
                if (t.rightPinyin) arr[1] = t.rightPinyin;
            } else if (n === 3) {
                if (t.leftPinyin) arr[0] = t.leftPinyin;
                if (t.midPinyin) arr[1] = t.midPinyin;
                if (t.rightPinyin) arr[2] = t.rightPinyin;
            }
            if (arr.some(x => !x) && typeof charPinyins === 'function') {
                const rawText = String(t.text || '').trim();
                const aligned = charPinyins(rawText, t.pinyin);
                for (let i = 0; i < n && i < aligned.length; i++) if (!arr[i]) arr[i] = aligned[i] || '';
            }
            return arr;
        }

        /**
         * 拼词语干扰项池：
         * - 与待选部分同类型（都是单字 / 都是英文词）；
         * - 排除题面、完整词语的任何一个部分、待选本身；
         * - 排除“能和已知部分凑成别的词”的部分（emitted blocked + 现场扫描同主题），
         *   否则会出现“看似也能拼成一个词”的歧义干扰。
         */
        function buildPairWordDistractors(target, topic, items, parts, hintIndex, prompt) {
            const lang = state.get('language');
            // 还能与本词某个部分凑成别的词的部分
            const blocked = new Set();
            const addBlocked = arr => (Array.isArray(arr) ? arr : []).forEach(x => blocked.add(judgeText(String(x))));
            addBlocked(target && target.blockedParts);
            addBlocked(target && target.blockedLeft);
            addBlocked(target && target.blockedRight);
            // 本词所有部分都不能当干扰
            const selfKeys = new Set(parts.map(t => judgeText(t)));
            // 现场扫描同主题：已选/题面 + 任意部分 → 别的词
            for (const it of items) {
                if (!it) continue;
                const otherParts = partsOf(it);
                for (const key of selfKeys) {
                    if (otherParts.some(op => judgeText(op) === key)) {
                        // it 与本词共享某部分 → it 的其它部分可能凑成别的词；排除它们
                        otherParts.forEach(op => { if (judgeText(op) !== key) blocked.add(judgeText(op)); });
                    }
                }
            }
            const promptKey = judgeText(prompt || '');

            const map = new Map();
            const consider = (text, pinyin) => {
                const raw = String(text == null ? '' : text).trim();
                if (!raw) return;
                const shown = displayTextFor({ text: raw });
                const key = judgeText(shown);
                if (!key || key === promptKey) return;
                if (selfKeys.has(key) || blocked.has(key) || blocked.has(judgeText(raw))) return;
                if (!map.has(key)) map.set(key, { text: shown, pinyin: pinyin || '' });
            };
            // 收集同类型部分
            for (const it of items) {
                if (!it || it === target) continue;
                const ps = partsOf(it);
                const pys = partPinyinsOf(it, ps);
                // 与待选同类型：中文单字 vs 英文词
                const singleChar = lang === 'zh' ? (s) => Array.from(s).length === 1 : () => true;
                ps.forEach((part, i) => { if (singleChar(part)) consider(part, pys[i] || ''); });
            }
            // 兜底：不够时放宽（仍排除自身/题面/blocked）
            if (map.size < 3) {
                for (const it of items) {
                    if (!it || it === target) continue;
                    const ps = partsOf(it); const pys = partPinyinsOf(it, ps);
                    ps.forEach((part, i) => consider(part, pys[i] || ''));
                }
            }
            return Array.from(map.values());
        }

        // =============== 拓展玩法（v2.9）===============
        // 三个新玩法都建立在 find 的出题/判定语义上，只是"看什么 / 怎么看 / 多快"不同，
        // 因此判定结果沿用 correct / wrong，计分、特效、语音全部复用 game 现有流程。
        // 它们不参与 detect() 自动接管，只由 game 层的"随机玩法"显式选中。

        /** 通用：当前主题里排除目标后的干扰词池（与 find 同屏去重一致） */
        function decoyPool(target, topic) {
            const t = state.get('currentTopic') || topic || {};
            const items = (t.items || []).filter(i =>
                i && target && i.text !== target.text && !onScreenNormalized().has(judgeText(displayTextFor(i)))
            );
            return items;
        }

        // ---- 找不同：所有干扰项都是同一个字，目标唯一 ----
        MODES.odd = {
            id: 'odd',
            label: '找出不一样的那个',
            presentation: { hint: '👀 火眼金睛 · 找出和其他不同的那个' },
            detect() { return false; },
            init(target, topic) {
                const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
                if (core && typeof core.chooseOddDecoy === 'function') {
                    const rawScreen = (App.get('screenProbe') && typeof App.get('screenProbe').visibleTexts === 'function')
                        ? App.get('screenProbe').visibleTexts((v) => v) : [];
                    const screen = Array.isArray(rawScreen) ? rawScreen : Array.from(rawScreen || []);
                    state.set('oddDecoy', core.chooseOddDecoy({ target, topic, screenTexts: screen, displayText: (item) => displayTextFor(item) }));
                } else {
                    const pool = decoyPool(target, topic);
                    // 选一个固定干扰字，整局只用这一个，最大化"找不同"的视觉对比
                    state.set('oddDecoy', pool.length ? pool[Math.floor(Math.random() * pool.length)] : null);
                }
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() {
                const target = state.get('currentTarget');
                const topic = state.get('currentTopic');
                const decoy = state.get('oddDecoy');
                const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
                if (core && typeof core.pickOddSpawn === 'function') {
                    const rawScreen = (App.get('screenProbe') && typeof App.get('screenProbe').visibleTexts === 'function')
                        ? App.get('screenProbe').visibleTexts((v) => v) : [];
                    const screen = Array.isArray(rawScreen) ? rawScreen : Array.from(rawScreen || []);
                    const res = core.pickOddSpawn({ target, decoy, screenTexts: screen, missCount: state.get('targetSpawnMiss') || 0, displayText: (item) => displayTextFor(item) });
                    state.set('targetSpawnMiss', res.missCount || 0);
                    return res.item || null;
                }
                if (!target || !topic) return null;
                const screen = onScreenNormalized();
                const targetShown = screen.has(judgeText(displayTextFor(target)));
                if (!targetShown) {
                    state.set('targetSpawnMiss', 0);
                    return target;
                }
                // 干扰项少量补刷即可：只在该字不在屏上时补，避免刷屏
                if (decoy && !screen.has(judgeText(displayTextFor(decoy)))) {
                    state.set('targetSpawnMiss', (state.get('targetSpawnMiss') || 0) + 1);
                    return decoy;
                }
                return null;
            },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji() { return false; },
            applyItemMetadata() {},
            handleClick(el, item, displayText) {
                const target = state.get('currentTarget');
                if (!target) return exports.verdict(exports.VERDICT.IGNORE);
                const hit = judgeText(displayText).toLowerCase() === judgeText(displayTextFor(target)).toLowerCase();
                return exports.verdict(hit ? exports.VERDICT.CORRECT : exports.VERDICT.WRONG);
            },
            handleMissed(el, item) {
                const target = state.get('currentTarget');
                if (target && item.text === target.text && !el.classList.contains('already-clicked')) {
                    state.set('wrongAttempts', state.get('wrongAttempts') + 1);
                    state.set('targetSpawnMiss', 1);
                }
            }
        };

        // ---- 限时冲刺：规则同 find，倒计时由 game 层驱动 ----
        // 遮遮看：候选字被线条图形部分遮挡，多选一找出目标（static 图层渲染）。
        MODES.peek = {
            id: 'peek',
            label: '遮遮看',
            hint: '🫣 遮遮看 · 从线条遮挡里找出目标字',
            runner: 'static',
            presentation: { hint: '🫣 遮遮看 · 从线条遮挡里找出目标字' },
            detect() { return false; },
            init() { state.set('targetSpawnMiss', 0); },
            pickSpawn() { return null; },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji() { return true; },
            applyItemMetadata() {},
            handleClick(el, item, displayText) { return MODES.find.handleClick(el, item, displayText); },
            handleMissed() {},
            mount({ layer, target, topic }) {
                const peek = App.get('peek');
                if (peek && target) peek.renderInto(layer, target, topic);
            }
        };

        MODES.rush = {
            id: 'rush',
            label: '限时冲刺',
            presentation: { label: '⚡ 限时！', hint: '⚡ 限时冲刺 · 快！在时间内点出目标' },
            timer: { seconds: 6 },
            detect() { return false; },
            init(target, topic) { state.set('targetSpawnMiss', 0); },
            pickSpawn() { return MODES.find.pickSpawn(); },
            getDisplayText(item) { return displayTextFor(item); },
            shouldSkipEmoji() { return false; },
            applyItemMetadata() {},
            handleClick(el, item, displayText) { return MODES.find.handleClick(el, item, displayText); },
            handleMissed(el, item) { return MODES.find.handleMissed(el, item); }
        };

        /** 无领域桥接时的最小目录；生产环境以 variants.ts 为唯一真相。 */
        const DEFAULT_PLAY_VARIANTS = [
            { id: 'find', name: '找一找', hint: '听一听，点出目标', access: { minTier: 'free' } },
            { id: 'odd', name: '火眼金睛', hint: '找出和其他不一样的那个', access: { minTier: 'free' }, randomEligible: true },
            { id: 'rush', name: '限时冲刺', hint: '每题 6 秒，快！点出目标', access: { minTier: 'free' }, randomEligible: true },
            { id: 'peek', name: '遮遮看', hint: '从遮挡里认出目标字，点出来', access: { minTier: 'free' }, randomEligible: false }
        ];
        const runtimeVariants = new Map();
        function getPlayVariants() {
            const core = coreGameplay();
            if (core && typeof core.listPlayVariants === 'function') {
                const list = core.listPlayVariants();
                if (Array.isArray(list) && list.length) return list;
            }
            const merged = DEFAULT_PLAY_VARIANTS.map(v => ({ ...v, access: { ...v.access } }));
            runtimeVariants.forEach(v => {
                if (!merged.some(item => item.id === v.id)) merged.push(v);
            });
            return merged;
        }
        Object.defineProperty(exports, 'PLAY_VARIANTS', {
            get: function () { return getPlayVariants(); },
            enumerable: true,
            configurable: true
        });
        exports.isPlayVariant = function (id) {
            const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
            if (core && typeof core.isPlayVariant === 'function') return core.isPlayVariant(id);
            return getPlayVariants().some(v => v.id === id);
        };
        exports.getVariantMeta = function (id) {
            const core = coreGameplay();
            if (core && typeof core.getPlayVariantMeta === 'function') {
                const meta = core.getPlayVariantMeta(id);
                if (meta) return meta;
            }
            return getPlayVariants().find(v => v.id === id) || null;
        };
        exports.RUSH_SECONDS = 6;

        // =============== Mode / Runner resolution (Step 2) ===============

        // Runner = how items are presented/interacted (dynamic stream vs static layout).
        // Mode = question/rule/judgement. Both are resolved centrally here.
        const RUNNERS = {
            dynamic: { id: 'dynamic', label: '动态' },
            static:  { id: 'static',  label: '静态' }
        };
        exports.registerRunner = function (runner) {
            if (runner && runner.id) RUNNERS[runner.id] = runner;
        };
        exports.getRunner = function (id) { return RUNNERS[id] || RUNNERS.dynamic; };

        function resolveRunner(topic, mode) {
            const selected = mode && mode.id ? mode : exports.getMode();
            const declared = typeof selected.runner === 'function'
                ? selected.runner(topic, state)
                : selected.runner;
            if (declared && RUNNERS[declared]) return RUNNERS[declared];
            if (state.get('fighterMode')) return RUNNERS.dynamic;
            return RUNNERS.dynamic;
        }
        exports.resolveRunner = resolveRunner;

        let _sessionVariantId = null;

        /** 当前用户选择的拓展玩法（random 由会话缓存决定具体变体）。 */
        function currentVariantPref() {
            const core = coreGameplay();
            if (core && typeof core.normalizeVariantPref === 'function') {
                return core.normalizeVariantPref(state.get('playVariant'));
            }
            const variant = state.get('playVariant');
            return (variant === 'random' || variant === 'off' || exports.isPlayVariant(variant)) ? variant : 'find';
        }

        /** 每局随机一个拓展玩法；只在当前用户等级可用池中抽取。 */
        function pickRandomVariantId() {
            if (_sessionVariantId) return _sessionVariantId;
            const access = App.get('access');
            const pool = getPlayVariants().filter(v => v.id !== 'find' && v.randomEligible === true
                && (!access || access.canUse(v)));
            const picked = pool[Math.floor(Math.random() * pool.length)];
            _sessionVariantId = picked ? picked.id : 'find';
            return _sessionVariantId;
        }
        exports.beginVariantSession = function () {
            const variant = currentVariantPref();
            _sessionVariantId = null;
            if (variant === 'random') return pickRandomVariantId();
            return (variant && variant !== 'off') ? variant : 'find';
        };
        exports.currentVariantId = function () {
            const variant = currentVariantPref();
            if (!variant || variant === 'off') return 'find';
            if (variant === 'random') return _sessionVariantId || 'find';
            return variant;
        };

        /**
         * Resolve the mode for a topic.
         * Selection is delegated to domain resolver (registry/contract stage 2);
         * static/dialogue resolvers are still used for side effects and runtime objects.
         */
        function resolveMode(topic) {
            const core = (typeof window !== 'undefined') ? window.__gameplayCore : null;
            const access = App.get('access');
            const pref = core && typeof core.normalizeVariantPref === 'function'
                ? core.normalizeVariantPref(state.get('playVariant'))
                : currentVariantPref();
            if (pref === 'random' && !_sessionVariantId) pickRandomVariantId();

            const ctx = core && typeof core.buildResolutionContext === 'function'
                ? core.buildResolutionContext()
                : {
                    settings: {
                        playVariant: state.get('playVariant'),
                        playStyle: state.get('playStyle'),
                        orderedStyle: state.get('orderedStyle'),
                        language: state.get('language')
                    },
                    sessionVariantId: _sessionVariantId,
                    fighterMode: !!state.get('fighterMode'),
                    levelId: state.get('currentLevelId')
                };
            // keep session variant in sync for random mode
            if (!ctx.sessionVariantId) ctx.sessionVariantId = _sessionVariantId;
            ctx.settings = ctx.settings || {};
            ctx.settings.playVariant = pref;

            const id = core && typeof core.resolveModeId === 'function'
                ? core.resolveModeId(topic, ctx)
                : null;

            if (id === 'dialogue') {
                if (typeof _dialogueResolver === 'function') {
                    const dlg = _dialogueResolver();
                    if (dlg) return dlg;
                }
                if (MODES.dialogue) return MODES.dialogue;
            }
            if (id === 'static-order' || id === 'static-find') {
                if (typeof _staticResolver === 'function') {
                    const staticMode = _staticResolver(topic);
                    if (staticMode) return staticMode;
                }
                // fall through to legacy resolution if static resolver unavailable
            } else if (id && MODES[id]) {
                // 所有已注册变体共用同一访问门槛，不再按具体 ID 分派。
                if (id !== 'find' && exports.isPlayVariant(id)
                    && access && !access.canUse(exports.getVariantMeta(id) || { id })) return MODES.find;
                return MODES[id];
            } else if (id && id !== 'find' && exports.isPlayVariant(id)) {
                console.warn(`[modes] variant runtime is not registered: ${id}`);
                return MODES.find;
            }

            // Legacy fallback (should be rare): keep old behavior if domain unavailable.
            if (topic && (topic.playType === 'word-pair' || topic.type === 'word-pair')) return MODES['pair-word'];
            if (topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math')) return MODES.math || MODES.find;
            if (topic && (topic.playType === 'dialogue' || topic.playMode === 'dialogue' || topic.type === 'dialogue')) {
                if (typeof _dialogueResolver === 'function') { const dlg = _dialogueResolver(); if (dlg) return dlg; }
            }
            if (typeof _staticResolver === 'function') { const sm = _staticResolver(topic); if (sm) return sm; }
            if (MODES.match && MODES.match.detect(topic)) return MODES.match;
            if (MODES.build && MODES.build.detect(topic)) return MODES.build;
            const variant = currentVariantPref();
            if (variant && variant !== 'off' && variant !== 'find') {
                const vid = variant === 'random' ? pickRandomVariantId() : variant;
                const allowed = core && typeof core.variantAllowed === 'function'
                    ? core.variantAllowed(topic, vid)
                    : !!exports.getVariantMeta(vid);
                if (allowed && vid && MODES[vid] && (!access || access.canUse(exports.getVariantMeta(vid) || { id: vid }))) return MODES[vid];
            }
            return MODES.find;
        }
        exports.resolveMode = resolveMode;

        /** Single entry: resolve { mode, runner } for a topic. */
        exports.resolve = function (topic) {
            const mode = resolveMode(topic);
            const runner = resolveRunner(topic, mode);
            return { mode, runner };
        };

        /** Static/dedicated mode registration (modes-static.js, math, dialogue). */
        exports.registerMode = function (mode) {
            if (mode && mode.id) MODES[mode.id] = normalizeMode(mode);
        };

        /** 注册同构拓展：元信息进入领域目录，运行对象进入同一模式注册表。 */
        exports.registerVariant = function (meta, mode) {
            const definition = mode || (meta && meta.mode);
            if (!meta || typeof meta.id !== 'string' || !meta.id) throw new Error('[modes] variant id is required');
            if (!definition || definition.id !== meta.id) {
                throw new Error(`[modes] variant runtime id must match meta id: ${meta.id}`);
            }
            if (MODES[meta.id] || exports.getVariantMeta(meta.id)) {
                throw new Error(`[modes] duplicate variant: ${meta.id}`);
            }
            const core = coreGameplay();
            if (core && typeof core.registerPlayVariant === 'function') core.registerPlayVariant(meta);
            try {
                exports.registerMode(definition);
                runtimeVariants.set(meta.id, { ...meta, access: { ...meta.access } });
            } catch (error) {
                if (core && typeof core.unregisterPlayVariant === 'function') core.unregisterPlayVariant(meta.id);
                throw error;
            }
            return MODES[meta.id];
        };

        exports.unregisterVariant = function (id) {
            if (!runtimeVariants.has(id)) return false;
            const core = coreGameplay();
            if (core && typeof core.unregisterPlayVariant === 'function') core.unregisterPlayVariant(id);
            runtimeVariants.delete(id);
            delete MODES[id];
            return true;
        };

        /**
         * 统一判定结果（判定结果对象化）：
         * 所有玩法内核的 handleClick 返回同一种结果对象，game 层只按 outcome 走统一流程，
         * 新增玩法不再需要改 game.js 的分支。
         *   CORRECT 答对    WRONG 答错    PARTIAL 中途态（不计分）    IGNORE 静默忽略
         */
        exports.VERDICT = Object.freeze({
            CORRECT: 'correct',
            WRONG: 'wrong',
            PARTIAL: 'partial',
            IGNORE: 'ignore'
        });

        /**
         * 构造统一判定结果对象
         * @param {string} outcome VERDICT.* 语义分类
         * @param {Object} [patch] 附加字段
         *   countWrong 是否计入“主动点错”统计（默认：答错时计入；
         *               若 handler 自行计数则置 false，避免重复计数）
         *   handler    玩法专属反应函数 (element, item, verdict) => void，
         *               存在时接管默认流程（数学 / 拼一拼 / 静态点选等）
         */
        exports.verdict = function (outcome, patch) {
            const o = outcome || exports.VERDICT.IGNORE;
            return Object.assign({
                outcome: o,
                countWrong: o === exports.VERDICT.WRONG,
                handler: null
            }, patch || {});
        };

        /** 统一玩法接口：缺省填充，保证每个内核都具备完整钩子，避免调用方各自兜底不一致 */
        const MODE_DEFAULTS = {
            label: '找到',
            detect() { return false; },
            init() {},
            pickSpawn() { return null; },
            pickBatch() { return null; },
            getDisplayText(item) { return (item && item.text) || ''; },
            shouldSkipEmoji() { return false; },
            applyItemMetadata() {},
            handleClick() { return exports.verdict(exports.VERDICT.IGNORE); },
            handleMissed() {}
        };
        function normalizeMode(mode) {
            return Object.assign({}, MODE_DEFAULTS, mode, { id: mode.id, label: mode.label || MODE_DEFAULTS.label });
        }

        /** 列出全部玩法元信息（UI / 调试用，顺序稳定） */
        exports.listModes = function () {
            return Object.keys(MODES).sort().map(id => ({ id, label: MODES[id].label || id }));
        };

        /** 根据主题解析模式 id（开局前用，避免重复判定） */
        exports.resolveModeId = function (topic) {
            return resolveMode(topic).id;
        };

        exports.initForTarget = function (target, topic) {
            // 换题才换随机形态：同一题内所有渲染点稳定复用
            _displaySeq += 1;
            _displayCache.clear();
            // 动态玩法不再换题清屏：旧题泡泡按自己的寿命自然飞走，
            // 新旧形态差异由 judgeText 在判定时归一处理。
            const mode = resolveMode(topic);
            state.set('currentMode', mode.id);
            mode.init(target, topic);
            return mode;
        };

        exports.getMode = function (id) {
            return MODES[id || state.get('currentMode')] || MODES.find;
        };

        exports.getModeLabel = function () {
            return exports.getMode().label || '找到';
        };

        exports.pickSpawnItem = function () {
            return exports.getMode().pickSpawn();
        };

        /** 成批补发（目前仅动态拼句实现）；返回数组或 null */
        exports.pickBatch = function () {
            const mode = exports.getMode();
            return (mode && typeof mode.pickBatch === 'function') ? mode.pickBatch() : null;
        };

        exports.getDisplayText = function (item) {
            return exports.getMode().getDisplayText(item);
        };

        exports.shouldSkipEmoji = function (item) {
            return !!exports.getCapability('spawn').noEmoji || exports.getMode().shouldSkipEmoji(item);
        };

        exports.applyItemMetadata = function (el, item) {
            const mode = exports.getMode();
            if (mode.applyItemMetadata) mode.applyItemMetadata(el, item);
        };

        /** 处理点击 — 返回统一判定结果对象（outcome + 可选 handler） */
        exports.handleClick = function (el, item, displayText) {
            // 换题遗留节点统一失效，避免旧文本被新题内核误判为正确或错误。
            if (el && (el.classList.contains('target-expired') || el.classList.contains('math-choice-expired'))) {
                return exports.verdict(exports.VERDICT.IGNORE);
            }
            const mode = exports.getMode();
            const result = mode.handleClick(el, item, displayText);
            // 兜底：内核未给出判定对象时按“静默忽略”处理，绝不返回 null
            return result || exports.verdict(exports.VERDICT.IGNORE);
        };

        exports.handleMissed = function (el, item) {
            const mode = exports.getMode();
            if (mode.handleMissed) mode.handleMissed(el, item);
        };

    });
})();
