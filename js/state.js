// ====== state.js — 统一的游戏状态管理 (改进版) ======

(function () {
    'use strict';

    App.register('state', function (exports, App) {
        const utils = App.get('utils');

        /**
         * 状态结构定义 — 便于理解和验证每个字段的用途
         * @type {Object}
         */
        const STATE_STRUCTURE = {
            // ===== 持久化配置（从 localStorage 恢复）=====
            coins: { type: 'number', default: 0, storage: 'funnytype_coins' },
            itemCount: { type: 'number', default: 5, storage: 'funnytype_count' },
            speedLevel: { type: 'number', default: 3, storage: 'funnytype_speed' },
            fontScaleValue: { type: 'number', default: 10, storage: 'funnytype_font' },
            emojiScaleValue: { type: 'number', default: 20, storage: 'funnytype_emoji' },
            voiceProfile: { type: 'string', default: 'teacher_female', storage: 'funnytype_voice' },
            // 真实系统音色（空 = 自动选择该语言最佳音色）
            voiceZhName: { type: 'string', default: '', storage: 'funnytype_voice_zh' },
            voiceEnName: { type: 'string', default: '', storage: 'funnytype_voice_en' },
            tradMode: { type: 'boolean', default: false, storage: 'funnytype_trad' },
            // 题面常显：级数>2 时默认隐藏提示词，开启后始终显示（听障/看读儿童友好）
            showHintAlways: { type: 'boolean', default: false, storage: 'funnytype_show_hint' },
            // 玩法呈现：dynamic=持续漂动（原流水线）；static=静态点选 / 静态拖拽排序
            playStyle: { type: 'string', default: 'dynamic', storage: 'funnytype_play_style', enum: ['dynamic', 'static'] },
            // 静态拼句操作方式：drag=拖进方框（原有）；tap=依次点击泡泡拼句
            staticOrderStyle: { type: 'string', default: 'drag', storage: 'funnytype_static_order_style', enum: ['drag', 'tap'] },
            // 有序拼合类主题（古诗/日常口语/成语/词语）的呈现方式：tap=点击 drag=拖拽 dynamic=动态飘入
            orderedStyle: { type: 'string', default: 'tap', storage: 'funnytype_ordered_style', enum: ['tap', 'drag', 'dynamic'] },
            // 随机玩法：random=每局从记忆/找不同/限时里随机；也可锁定某个玩法；off=关闭拓展玩法
            playVariant: { type: 'string', default: 'random', storage: 'funnytype_play_variant', enum: ['random', 'off', 'find', 'memory', 'odd', 'rush'] },
            // 辅助信息：学单词泡泡显示中文释义；中文词条显示拼音。均可关闭。
            showWordZh: { type: 'boolean', default: true, storage: 'funnytype_show_word_zh' },
            showPinyin: { type: 'boolean', default: true, storage: 'funnytype_show_pinyin' },
            // 是否在数学题中语音报出答案（包含"等于几"等提示）
            // false 时仅报算式本身，不报"等于几"等冗长提示，减少干扰
            speakAnswer: { type: 'boolean', default: true, storage: 'funnytype_speak_answer' },

            // ===== 运行时状态（每次 startGame 重置）=====
            language: { type: 'string', default: null },
            currentTopic: { type: 'object', default: null },
            currentLevelId: { type: 'string', default: null },
            currentTarget: { type: 'object', default: null },
            gameActive: { type: 'boolean', default: false },
            paused: { type: 'boolean', default: false },
            correctOnce: { type: 'number', default: 0 },
            wrongAttempts: { type: 'number', default: 0 },
            streak: { type: 'number', default: 0 },
            maxStreak: { type: 'number', default: 0 },
            targetPool: { type: 'array', default: [] },
            gameItems: { type: 'array', default: [] },
            flyingElements: { type: 'array', default: [] },
            globalFlyingCounter: { type: 'number', default: 0 },
            currentSkin: { type: 'string', default: null },
            currentMode: { type: 'string', default: 'find', enum: ['find', 'build', 'match', 'static-find', 'static-order', 'math', 'basic', 'phrase', 'pair', 'fighter', 'memory', 'odd', 'rush', 'pair-word'] },
            fighterMode: { type: 'boolean', default: false },
            phraseChars: { type: 'array', default: [] },
            phrasePinyins: { type: 'array', default: [] },
            phraseNextIdx: { type: 'number', default: 0 },
            phraseDistractors: { type: 'array', default: [] },
            // 动态拼句按句推进（古诗）：每句的 token/拼音与当前句下标
            buildLines: { type: 'array', default: [] },
            buildLineIdx: { type: 'number', default: 0 },
            pairPromptChar: { type: 'string', default: '' },
            pairPromptPinyin: { type: 'string', default: '' },
            pairAnswerChar: { type: 'string', default: '' },
            pairAnswerPinyin: { type: 'string', default: '' },
            pairRelation: { type: 'string', default: 'antonym', enum: ['antonym', 'synonym'] },

            // ===== v2.7：玩法重构 — 每局目标进度 / 出题保证 / 跳过次数 =====
            targetTotal: { type: 'number', default: 15 },
            passRate: { type: 'number', default: 0.9 },
            targetSpawnMiss: { type: 'number', default: 0 },
            skipCount: { type: 'number', default: 0 },

            // ===== v2.0/P1：关卡进度 / 易错词（本地）=====
            levelStars: { type: 'object', default: {} },
            levelBest: { type: 'object', default: {} },
            levelCleared: { type: 'object', default: {} },
            easyWords: { type: 'array', default: [] },

            // ===== 数学模式（P1：答案流星雨 / 能量条 / 学习报告）=====
            mathQuestion: { type: 'object', default: null },
            mathChoices: { type: 'array', default: [] },
            mathEnergy: { type: 'number', default: 0 },
            mathOverdriveUntil: { type: 'number', default: 0 },
            mathShield: { type: 'boolean', default: false },
            mathSession: { type: 'object', default: null },
            mathQuestionStartedAt: { type: 'number', default: 0 },
            // 跨局保留的数学掌握度与错题队列
            mathSkills: { type: 'object', default: {} },
            mathReview: { type: 'array', default: [] },
            mathDaily: { type: 'object', default: {} }
        };

        /** 设置项取值范围 — 与 index.html 滑块 min/max 保持一致，供档位文案统一换算 */
        const SETTING_RANGES = {
            itemCount: { min: 1, max: 20 },
            speedLevel: { min: 1, max: 5 },
            fontScaleValue: { min: 6, max: 14 },
            emojiScaleValue: { min: 8, max: 30 }
        };

        // 飞行物大小从旧刻度 7~14 迁到新刻度 8~30；只允许迁移一次，避免每次 loadPrefs 重复翻倍
        const EMOJI_SCALE_MIGRATION_KEY = 'funnytype_emoji_scale_v2';

        const SCALE_LABELS = ['极小', '小', '中', '大', '很大', '巨大'];
        const SPEED_LABELS = ['很慢', '慢', '中', '快', '很快'];

        /** 统一的设置项档位文案 — 主菜单面板与暂停面板共用，避免同一数值显示不同档位 */
        exports.getSettingLabel = function (key, value) {
            const v = Number(value);
            if (!isFinite(v)) return String(value);
            if (key === 'speedLevel') {
                return SPEED_LABELS[Math.max(0, Math.min(4, Math.round(v) - 1))];
            }
            const range = SETTING_RANGES[key];
            if (!range) return String(value);
            if (key === 'itemCount') return String(v);
            const idx = Math.max(0, Math.min(5,
                Math.round((v - range.min) / (range.max - range.min) * 5)));
            return SCALE_LABELS[idx];
        };

        // 私有单例状态 — 必须用 freshState() 取 default 值，
        // 直接 spread STATE_STRUCTURE 会把 {type,default,storage} 定义对象当值 → NaN → 全站文字 0px 隐形
        let _state = freshState();

        /** 状态验证器 */
        function validateKey(key, value) {
            const def = STATE_STRUCTURE[key];
            if (!def) return true; // 未知键，保守处理
            if (def.type === 'number' && typeof value !== 'number') return false;
            if (def.type === 'boolean' && typeof value !== 'boolean') return false;
            if (def.type === 'string' && typeof value !== 'string') return false;
            if (def.type === 'array' && !Array.isArray(value)) return false;
            if (def.type === 'object' && typeof value !== 'object') return false;
            if (def.enum && !def.enum.includes(value)) return false;
            return true;
        }

        /** 默认状态工厂 */
        function freshState() {
            const state = {};
            Object.keys(STATE_STRUCTURE).forEach(key => {
                const def = STATE_STRUCTURE[key];
                state[key] = def.default !== undefined ? def.default : null;
            });
            return state;
        }

        /** 初始化：先恢复 localStorage 配置，再应用 CSS 变量 */
        exports.init = function () {
            exports.loadPrefs();
            exports.applyScales();
        };

        /** 状态完整性检查（开发/调试用） */
        exports.validate = function () {
            let errors = [];
            Object.keys(_state).forEach(key => {
                if (!validateKey(key, _state[key])) {
                    errors.push(`${key}: invalid type`);
                }
            });
            return errors;
        };

        /** 重新开始游戏时重置运行时状态（保留配置/游戏上下文） */
        exports.resetForGame = function () {
            // 要保持的键集合 - 持久化配置 + 游戏上下文
            const keepKeys = new Set([
                'coins', 'itemCount', 'speedLevel', 'fontScaleValue',
                'emojiScaleValue', 'voiceProfile', 'voiceZhName', 'voiceEnName',
                'tradMode', 'showHintAlways', 'playStyle',
                'staticOrderStyle', 'orderedStyle', 'playVariant', 'showWordZh', 'showPinyin', 'speakAnswer',
                'language', 'currentTopic', 'currentSkin', 'fighterMode',
                // v2.0/P1：关卡进度 / 易错词应跨局保留
                'levelStars', 'levelBest', 'levelCleared', 'easyWords',
                // 数学掌握度 / 错题队列 / 每日挑战跨局保留
                'mathSkills', 'mathReview', 'mathDaily'
            ]);

            const preserved = {};
            keepKeys.forEach(k => {
                if (_state.hasOwnProperty(k)) {
                    preserved[k] = _state[k];
                }
            });

            // 使用结构化的 fresh state
            _state = freshState();

            // 恢复保持的键
            keepKeys.forEach(k => {
                if (preserved.hasOwnProperty(k)) {
                    // 类型验证
                    if (validateKey(k, preserved[k])) {
                        _state[k] = preserved[k];
                    }
                }
            });

            // 确保 currentMode 有效
            if (!_state.currentMode || !STATE_STRUCTURE.currentMode.enum.includes(_state.currentMode)) {
                _state.currentMode = 'find';
            }
        };

        /** 状态快照 - 用于调试或撤销 */
        exports.getSnapshot = function () {
            return JSON.parse(JSON.stringify(_state));
        };

        /** 状态恢复 - 从快照恢复 */
        exports.restoreSnapshot = function (snapshot) {
            if (!snapshot || typeof snapshot !== 'object') return;
            Object.keys(snapshot).forEach(key => {
                if (validateKey(key, snapshot[key])) {
                    _state[key] = snapshot[key];
                }
            });
        };

        /** 代理访问 - 保持向后兼容，同时所有写操作集中在此文件 */
        exports.get = function (key) { return _state[key]; };
        exports.set = function (key, value) {
            if (validateKey(key, value)) {
                _state[key] = value;
            }
            return value;
        };
        exports.all = function () { return _state; };

        /** 金币持久化 — 存储键同样只取 STATE_STRUCTURE，避免调用处拼字面量 */
        exports.saveCoins = function () {
            const key = STATE_STRUCTURE.coins.storage;
            if (!utils.storageSet(key, String(_state.coins || 0))) {
                console.error('[state] 金币持久化失败:', key);
            }
        };

        /** 金币操作 */
        exports.addCoins = function (delta) {
            _state.coins = (_state.coins || 0) + delta;
            exports.saveCoins();
            App.get('events').emit('coins:change', _state.coins);
            return _state.coins;
        };

        /**
         * 保存单个偏好设置 — 持久化键只以 STATE_STRUCTURE 为唯一真相。
         * 未声明字段、类型不符、写入失败均抛出错误，不再静默忽略。
         */
        exports.savePref = function (key, value) {
            const def = STATE_STRUCTURE[key];
            if (!def) throw new Error(`[state] 未声明的设置项: ${key}`);
            if (!def.storage) throw new Error(`[state] 设置项未声明持久化键: ${key}`);
            if (!validateKey(key, value)) throw new Error(`[state] 设置值类型不合法: ${key}`);
            if (!utils.storageSet(def.storage, String(value))) {
                throw new Error(`[state] 设置项持久化失败: ${key} -> ${def.storage}`);
            }
            _state[key] = value;
            App.get('events').emit('setting:change', { key, value });
        };

        /** 应用字号/emoji 到 CSS 变量（带 NaN 兜底，防止文字隐形） */
        exports.applyScales = function () {
            const f = ((Number(_state.fontScaleValue) || 10) / 10).toFixed(2);
            const e = ((Number(_state.emojiScaleValue) || 20) / 10).toFixed(2);
            document.documentElement.style.setProperty('--font-scale', f);
            document.documentElement.style.setProperty('--emoji-scale', e);
        };

        /** 从 localStorage 恢复持久化配置（与 savePref 对应） */
        exports.loadPrefs = function () {
            const emojiMigrated = utils.storageGet(EMOJI_SCALE_MIGRATION_KEY) === '1';
            Object.keys(STATE_STRUCTURE).forEach(key => {
                const def = STATE_STRUCTURE[key];
                if (!def.storage) return;
                const raw = utils.storageGet(def.storage);
                if (raw === null || raw === undefined) return;
                let v;
                if (def.type === 'number') v = Number(raw);
                else if (def.type === 'boolean') v = raw === 'true';
                else v = raw;
                // 飞行物大小滑块旧范围 7~14 → 新范围 8~30（默认放大一倍）：
                // 老用户本地存的是旧刻度，×2 迁移；用一次性标记避免新刻度被反复翻倍
                if (key === 'emojiScaleValue' && !emojiMigrated && v <= 14) {
                    v = Math.min(30, v * 2);
                    utils.storageSet(def.storage, String(v));
                }
                if (validateKey(key, v)) _state[key] = v;
            });
            if (!emojiMigrated) utils.storageSet(EMOJI_SCALE_MIGRATION_KEY, '1');
        };

        /** 把 gameState 暴露到 window 兼容旧代码（过渡用） */
        Object.defineProperty(window, 'gameState', {
            get: function () { return _state; },
            configurable: true
        });

        /** 状态重置快捷方式 - 仅用于测试/调试 */
        exports.resetState = function () {
            _state = freshState();
        };

    });
})();