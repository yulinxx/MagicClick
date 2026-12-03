// ====== config.js — 所有静态配置（游戏皮肤、声音、速度映射等）======
(function () {
    'use strict';

    App.register('config', function (exports) {

        /**
         * 皮肤/场景配置 — 每个皮肤在 js/skins/<id>.js 中独立定义并自注册到 App.skins
         * 新增皮肤：新建 js/skins/<id>.js 文件（push 一个对象）+ 在 index.html 引入即可
         */
        exports.SKINS = App.skins || [];

        /** 声音角色配置 — 新增声音只需加一个对象 */
        exports.VOICE_PROFILES = {
            teacher_female: { id: 'teacher_female', label: '👩‍🏫 老师·女声', pitch: 1.10, rate: 1.05, gender: 'female' },
            teacher_male:   { id: 'teacher_male',   label: '👨‍🏫 老师·男声', pitch: 0.90, rate: 1.05, gender: 'male' },
            mom:            { id: 'mom',            label: '👩 妈妈',       pitch: 1.00, rate: 1.00, gender: 'female' },
            dad:            { id: 'dad',            label: '👨 爸爸',       pitch: 0.90, rate: 0.95, gender: 'male' },
            girl:           { id: 'girl',           label: '👧 小女孩',     pitch: 1.55, rate: 1.18, gender: 'female' },
            boy:            { id: 'boy',            label: '👦 小男孩',     pitch: 1.45, rate: 1.18, gender: 'male' },
            grandpa:        { id: 'grandpa',        label: '👴 老爷爷',     pitch: 0.65, rate: 0.82, gender: 'male' },
            grandma:        { id: 'grandma',        label: '👵 老奶奶',     pitch: 1.15, rate: 0.90, gender: 'female' }
        };

        /** 速度等级 → 飞行时长（秒） */
        exports.SPEED_MAP = { 1: 20, 2: 15, 3: 10, 4: 7, 5: 5 };

        /**
         * 临近减速（磁性辅助）— 纯视觉辅助，不参与命中判定。
         * radiusPx：约 1.2 个飞行物横向宽度，光标进入此范围开始减速，避免大范围误触发。
         * touchRadiusPx：触屏手指遮挡约 40~60px，半径放大到 1.6 倍，保证指下可感知。
         * minRate：最近处仍保留 35% 速度，冻结会让孩子误以为卡顿，也失去流水线观感。
         * measureIntervalMs：距离测量按 20Hz 节流，20 个飞行物时每秒仅 400 次矩形测量。
         * easeTauMs：速度因子指数平滑时间常数，约 140ms 完成大部分过渡，减速/恢复无突变。
         */
        exports.PROXIMITY_ASSIST = {
            radiusPx: 120,
            touchRadiusPx: 190,
            minRate: 0.35,
            measureIntervalMs: 50,
            easeTauMs: 140
        };

        /**
         * 每个泡泡的独立基准速度系数 — 用户要求"任意两个泡泡的速度差不超过 30%"。
         * 取乘性对称区间（几何平均=1，整体快慢不偏移）：
         *   max = √1.3 ≈ 1.1402，min = 1/√1.3 ≈ 0.8771 → max/min = 1.3（严格 ≤ 30%）。
         * 说明：用户口述的 [0.85, 1.15] 实际比值为 1.15/0.85 ≈ 1.353 > 1.3，
         * 会违反"任意两者比值 ≤ 1.3"的硬约束，故按 √1.3 收缩到本区间。
         * 取值方式：区间内均匀分布，不刻意避开贴边（区间本身已很窄，截断会让快慢分布失真）。
         * 该系数只作用于"基准速度"；临近减速（PROXIMITY_ASSIST）是独立乘子，不计入 30%。
         */
        exports.BUBBLE_SPEED = {
            min: 0.8771,
            max: 1.1402,
            maxRatio: 1.3
        };

        /**
         * 星级评定 — 准确率 = 答对次数 / (答对次数 + 点错次数)，漏点不计入。
         * 90%：15 题最多错 1 次；70%：最多错 6 次；50%：最多错 15 次；低于 50% 为 0 星。
         * 与 progress.js 的持久化阈值保持一致（90 / 70 / 50）。
         */
        exports.STAR_RULES = [
            { stars: 3, minPercent: 90 },
            { stars: 2, minPercent: 70 },
            { stars: 1, minPercent: 50 }
        ];

        /** 战斗机模式专用皮肤 */
        exports.FIGHTER_SKIN = {
            id: 'fighter',
            name: '战斗机',
            flying: ['✈️', '🛩️', '🔴', '⭐'],
            motion: 'creature-fly'
        };

        /** 音效包 — v2.6 SoundPack 驱动（unlocked=false 表示会员解锁） */
        exports.SOUND_PACKS = [
            {
                id: 'classic',
                name: '经典',
                masterVolume: 0.8,
                unlocked: true,
                sounds: {
                    shoot:   { type: 'osc', wave: 'sawtooth', f0: 800, f1: 200, dur: 0.15, vol: 0.15 },
                    hit:     { type: 'osc', wave: 'triangle', notes: [523, 659, 784], step: 0.09, dur: 0.28, vol: 0.3 },
                    miss:    { type: 'osc', wave: 'square', f: 110, dur: 0.3, vol: 0.18 },
                    combo:   { type: 'arpeggio', notes: [660, 880, 1320, 1760], step: 0.07, dur: 0.35, vol: 0.25 },
                    ui:      { type: 'click', dur: 0.06, vol: 0.2 },
                    levelUp: { type: 'arpeggio', notes: [523, 659, 784, 1047], step: 0.12, dur: 0.6, vol: 0.3 },
                    phrase:  { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 }
                }
            },
            {
                id: 'space', name: '星际', masterVolume: 0.8, unlocked: false,
                sounds: {
                    shoot:   { type: 'osc', wave: 'sawtooth', f0: 600, f1: 300, dur: 0.2, vol: 0.16 },
                    hit:     { type: 'osc', wave: 'triangle', notes: [440, 554, 659], step: 0.09, dur: 0.3, vol: 0.32 },
                    miss:    { type: 'osc', wave: 'square', f: 98, dur: 0.32, vol: 0.2 },
                    combo:   { type: 'arpeggio', notes: [587, 740, 880, 1046], step: 0.07, dur: 0.35, vol: 0.26 },
                    ui:      { type: 'click', dur: 0.06, vol: 0.2 },
                    levelUp: { type: 'arpeggio', notes: [440, 554, 659, 880], step: 0.12, dur: 0.6, vol: 0.3 },
                    phrase:  { type: 'tone', wave: 'sine', f: 520, dur: 0.2, vol: 0.25 }
                }
            },
            {
                id: 'ocean', name: '海洋', masterVolume: 0.8, unlocked: false,
                sounds: {
                    shoot:   { type: 'osc', wave: 'sine', f0: 500, f1: 250, dur: 0.18, vol: 0.16 },
                    hit:     { type: 'osc', wave: 'triangle', notes: [392, 523, 659], step: 0.09, dur: 0.28, vol: 0.3 },
                    miss:    { type: 'osc', wave: 'sine', f: 98, dur: 0.3, vol: 0.18 },
                    combo:   { type: 'arpeggio', notes: [523, 659, 784, 1046], step: 0.07, dur: 0.35, vol: 0.24 },
                    ui:      { type: 'click', dur: 0.06, vol: 0.2 },
                    levelUp: { type: 'arpeggio', notes: [392, 523, 659, 784], step: 0.12, dur: 0.6, vol: 0.3 },
                    phrase:  { type: 'tone', wave: 'sine', f: 440, dur: 0.2, vol: 0.25 }
                }
            },
            {
                id: 'candy', name: '糖果', masterVolume: 0.8, unlocked: false,
                sounds: {
                    shoot:   { type: 'osc', wave: 'square', f0: 900, f1: 300, dur: 0.14, vol: 0.14 },
                    hit:     { type: 'osc', wave: 'triangle', notes: [587, 880, 1046], step: 0.09, dur: 0.28, vol: 0.3 },
                    miss:    { type: 'osc', wave: 'square', f: 140, dur: 0.28, vol: 0.18 },
                    combo:   { type: 'arpeggio', notes: [740, 988, 1174, 1480], step: 0.07, dur: 0.35, vol: 0.24 },
                    ui:      { type: 'click', dur: 0.06, vol: 0.2 },
                    levelUp: { type: 'arpeggio', notes: [587, 880, 1046, 1318], step: 0.12, dur: 0.6, vol: 0.3 },
                    phrase:  { type: 'tone', wave: 'sine', f: 660, dur: 0.2, vol: 0.25 }
                }
            }
        ];

        /** 游戏目标数量 — 可配置；所有关卡最低不少于 MIN_TARGET_TOTAL 题 */
        exports.MIN_TARGET_TOTAL = 15;
        exports.TARGET_TOTAL = exports.MIN_TARGET_TOTAL;
        exports.PASS_RATE = 0.9;

        /** v2.0/P0：关卡定义 — 学科/类别/难度 → 玩法参数 */
        exports.LEVELS = [
            // 语言 / 字母
            { levelId: 'en-alphabet-lv1', subjectId: 'language', categoryId: 'en-alphabet', difficulty: 1, mode: 'find', vocabSize: 1, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 单词（v2.0：词汇量递增，对应常用词库规模）
            { levelId: 'en-word-lv1', subjectId: 'language', categoryId: 'en-words', difficulty: 1, mode: 'find', vocabSize: 10, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'en-word-lv2', subjectId: 'language', categoryId: 'en-words', difficulty: 2, mode: 'find', vocabSize: 50, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'en-word-lv3', subjectId: 'language', categoryId: 'en-words', difficulty: 3, mode: 'find', vocabSize: 150, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'en-word-lv4', subjectId: 'language', categoryId: 'en-words', difficulty: 4, mode: 'find', vocabSize: 300, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'en-word-lv5', subjectId: 'language', categoryId: 'en-words', difficulty: 5, mode: 'find', vocabSize: 600, targetTotal: 16, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 拼音（两档：题量与识读范围递进）
            { levelId: 'zh-pinyin-lv1', subjectId: 'language', categoryId: 'zh-pinyin', difficulty: 1, mode: 'find', vocabSize: 12, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'zh-pinyin-lv2', subjectId: 'language', categoryId: 'zh-pinyin', difficulty: 2, mode: 'find', vocabSize: 27, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 汉字（两档：题量与字库范围递进）
            { levelId: 'zh-char-lv1', subjectId: 'language', categoryId: 'zh-chars', difficulty: 1, mode: 'find', vocabSize: 20, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'zh-char-lv2', subjectId: 'language', categoryId: 'zh-chars', difficulty: 2, mode: 'find', vocabSize: 50, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 成语
            { levelId: 'zh-idiom-lv1', subjectId: 'language', categoryId: 'zh-idioms', difficulty: 1, mode: 'build', vocabSize: 4, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 词句
            { levelId: 'zh-phrase-lv1', subjectId: 'language', categoryId: 'zh-phrases', difficulty: 1, mode: 'build', vocabSize: 5, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 中文词语（拼字）
            { levelId: 'zh-word-lv1', subjectId: 'language', categoryId: 'zh-words', difficulty: 1, mode: 'build', vocabSize: 20, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 反义词 / 同义词（配对）
            { levelId: 'zh-antonym-lv1', subjectId: 'language', categoryId: 'zh-antonyms', difficulty: 1, mode: 'match', vocabSize: 10, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'zh-synonym-lv1', subjectId: 'language', categoryId: 'zh-synonyms', difficulty: 1, mode: 'match', vocabSize: 10, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            // 语言 / 古诗 / 日常口语句（静态拖拽排序）
            { levelId: 'zh-poem-lv1', subjectId: 'language', categoryId: 'zh-poems', difficulty: 1, mode: 'static-order', vocabSize: 12, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' },
            { levelId: 'en-sentence-lv1', subjectId: 'language', categoryId: 'en-sentences', difficulty: 1, mode: 'static-order', vocabSize: 10, targetTotal: 15, passRate: 0.9, speedLevel: 3, skinId: 'default', soundPackId: 'classic' }
        ];

    });
})();
