// ====== state.js — 统一的游戏状态管理 (改进版) ======

(function () {
    'use strict';

    App.register('state', function (exports, App) {
        const utils = App.get('utils');
        const events = App.get('events');

        // 持久化边界：默认沿用旧 utils 封装；组合根注入 StoragePort 后统一走端口。
        // set/remove 保留布尔返回值，让 savePref / saveCoins 能继续报告写入失败。
        let _storage = {
            get: key => utils.storageGet(key),
            set: (key, value) => utils.storageSet(key, value),
            remove: key => utils.storageRemove(key)
        };
        exports.configure = function (options) {
            const port = options && options.storage;
            if (!port || typeof port.get !== 'function' || typeof port.set !== 'function' || typeof port.remove !== 'function') return;
            _storage = {
                get(key) { try { return port.get(key); } catch (_err) { return null; } },
                set(key, value) { try { port.set(key, value); return true; } catch (_err) { return false; } },
                remove(key) { try { port.remove(key); return true; } catch (_err) { return false; } }
            };
        };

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
            tradMode: { type: 'boolean', default: false, storage: 'funnytype_trad' },
            // 题面常显：面向 10 岁以下儿童，默认开启 —— 低龄孩子需要一直看得见题目，
            // 靠"听音辨认"隐藏题面会让看不懂字的孩子无从下手。家长可在设置里关掉。
            showHintAlways: { type: 'boolean', default: true, storage: 'funnytype_show_hint' },
            // 提示文字自动淡化效果；提示框 / 答题槽位 / 重听按钮不删除
            hintEffect: { type: 'string', default: 'off', storage: 'funnytype_hint_effect', enum: ['off', 'hide-text', 'translucent'] },
            hintEffectDelayMs: { type: 'number', default: 1500, storage: 'funnytype_hint_effect_delay' },
            // levelId -> inherit/off/hide-text/translucent；JSON 字符串用于现有 localStorage 持久化
            hintEffectByLevel: { type: 'string', default: '{}', storage: 'funnytype_hint_effect_by_level' },
            // 玩法呈现：dynamic=持续漂动（原流水线）；static=静态点选 / 静态拖拽排序
            playStyle: { type: 'string', default: 'dynamic', storage: 'funnytype_play_style', enum: ['dynamic', 'static'] },
            // 静态拼句操作方式：drag=拖进方框（原有）；tap=依次点击泡泡拼句
            staticOrderStyle: { type: 'string', default: 'drag', storage: 'funnytype_static_order_style', enum: ['drag', 'tap'] },
            // 有序拼合类主题（古诗/日常口语/成语/词语）的呈现方式：tap=点击 drag=拖拽 dynamic=动态飘入
            orderedStyle: { type: 'string', default: 'tap', storage: 'funnytype_ordered_style', enum: ['tap', 'drag', 'dynamic'] },
            // 随机玩法：random=每局从已登记且允许随机的变体中抽取；也可锁定某个玩法；off=关闭拓展玩法。
            // 具体 ID 由玩法注册表校验，未知历史值在领域解析层回退 find，避免新变体被旧枚举挡在存档外。
            playVariant: { type: 'string', default: 'random', storage: 'funnytype_play_variant' },
            // 辅助信息：学单词泡泡显示中文释义；中文词条显示拼音；对话舞台显示中文。均可关闭。
            showWordZh: { type: 'boolean', default: true, storage: 'funnytype_show_word_zh' },
            showPinyin: { type: 'boolean', default: true, storage: 'funnytype_show_pinyin' },
            // 英语对话：是否在气泡与回应卡上显示中文释义（关闭后纯英文，鼓励听读理解）
            showDialogueZh: { type: 'boolean', default: true, storage: 'funnytype_show_dialogue_zh' },
            // 是否在数学题中语音报出答案（包含"等于几"等提示）
            // false 时仅报算式本身，不报"等于几"等冗长提示，减少干扰
            speakAnswer: { type: 'boolean', default: true, storage: 'funnytype_speak_answer' },
            // 发音音色（兼容旧存档保留字段）：统一规则为“使用/提问=女声，答对/最终再报=男声”，
            // 不再提供手动切换；本地录音按 manifest 的 {female,male} 取文件，缺失时回退另一性别。
            speakGender: { type: 'string', default: 'female', storage: 'funnytype_speak_gender', enum: ['female', 'male'] },
            // 场景皮肤：random=每局随机；其它值为 js/skins/<id>.js 注册的皮肤 id
            skinChoice: { type: 'string', default: 'random', storage: 'funnytype_skin_choice' },

            // ===== User entitlement (framework) =====
            // free/plus/pro... extendable; gates skins/modes/levels via access.minTier
            userTier: { type: 'string', default: 'free', storage: 'funnytype_user_tier' },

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
            globalFlyingCounter: { type: 'number', default: 0 },
            currentSkin: { type: 'string', default: null },
            // 玩法 id 由领域注册表决定；这里仅做字符串兜底，非法值在运行时回退 find。
            currentMode: { type: 'string', default: 'find' },
            // 英语对话：当前幕内的第几组 A/B 来回（从 0 开始）与本幕总组数
            dialogueStep: { type: 'number', default: 0 },
            dialogueStepTotal: { type: 'number', default: 0 },
            fighterMode: { type: 'boolean', default: false },
            pairPromptChar: { type: 'string', default: '' },
            pairPromptPinyin: { type: 'string', default: '' },
            pairAnswerChar: { type: 'string', default: '' },
            pairAnswerPinyin: { type: 'string', default: '' },
            pairRelation: {
                type: 'string',
                default: 'antonym',
                enum: ['antonym', 'synonym'],
                storage: 'funnytype_pair_relation'
            },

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

            // ===== 数学模式（P1：答案流星雨 / 学习报告）=====
            mathQuestion: { type: 'object', default: null },
            mathChoices: { type: 'array', default: [] },
            mathSession: { type: 'object', default: null },
            mathQuestionStartedAt: { type: 'number', default: 0 },
            // 跨局保留的数学掌握度与错题队列
            mathSkills: { type: 'object', default: {} },
            mathReview: { type: 'array', default: [] },
            mathDaily: { type: 'object', default: {} }
        };

        // ===== 状态分片：settings（持久化偏好）/ progress（跨局学习记录）/ session（单局运行时）=====
        // 以前 resetForGame 靠手写 keepKeys 白名单，新增字段极易遗漏；现在由分片自动推导。
        const PROGRESS_KEYS = new Set([
            'coins', 'levelStars', 'levelBest', 'levelCleared', 'easyWords',
            'mathSkills', 'mathReview', 'mathDaily'
        ]);
        // 这些字段虽属单局语义，但按产品约定跨局保留（当前主题/皮肤/战斗机/语言）。
        const PRESERVE_SESSION_KEYS = new Set(['language', 'currentTopic', 'currentSkin', 'fighterMode']);

        function sliceOf(key) {
            if (PROGRESS_KEYS.has(key)) return 'progress';
            if (STATE_STRUCTURE[key] && STATE_STRUCTURE[key].storage) return 'settings';
            return 'session';
        }

        // 飞行物大小从旧刻度 7~14 迁到新刻度 8~30；只允许迁移一次，避免每次 loadPrefs 重复翻倍
        const EMOJI_SCALE_MIGRATION_KEY = 'funnytype_emoji_scale_v2';

        /**
         * 状态 schema 版本：持久化结构或语义变化时 +1，并在 STATE_MIGRATIONS 中补一条迁移。
         * 迁移函数按版本号从旧到新依次执行，执行完写回新版本号。
         */
        const STATE_VERSION = 2;
        const STATE_VERSION_KEY = 'funnytype_state_version';
        const STATE_MIGRATIONS = {
            // v1 -> v2：飞行物 DOM 引用迁出 state（由 flyingRegistry 管理），清理历史残留键。
            1: function () {
                _storage.remove('funnytype_flying_elements');
            }
        };

        function migrateState() {
            const stored = Number(_storage.get(STATE_VERSION_KEY));
            const from = Number.isFinite(stored) && stored > 0 ? stored : 1;
            if (from >= STATE_VERSION) return;
            for (let v = from; v < STATE_VERSION; v++) {
                const migrate = STATE_MIGRATIONS[v];
                if (typeof migrate === 'function') migrate();
            }
            _storage.set(STATE_VERSION_KEY, String(STATE_VERSION));
        }
        exports.STATE_VERSION = STATE_VERSION;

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
                const defaultValue = def.default;
                // 数组和对象必须逐局复制，否则 resetForGame 会重新引用被上一局修改过的同一容器。
                if (Array.isArray(defaultValue)) state[key] = defaultValue.slice();
                else if (defaultValue && typeof defaultValue === 'object') state[key] = { ...defaultValue };
                else state[key] = defaultValue !== undefined ? defaultValue : null;
            });
            return state;
        }

        /** 初始化：先执行 schema 迁移，再恢复 localStorage 配置，最后应用 CSS 变量 */
        exports.init = function () {
            migrateState();
            exports.loadPrefs();
            exports.applyScales();
        };

        /** 状态完整性检查（开发/调试用） */
        exports.validate = function () {
            const errors = [];
            Object.keys(_state).forEach(key => {
                if (!validateKey(key, _state[key])) {
                    errors.push(`${key}: invalid type`);
                }
            });
            return errors;
        };

        /** 重新开始游戏：只重置 session 分片，settings/progress 与显式保留的上下文自动留下。 */
        exports.resetForGame = function () {
            const preserved = {};
            Object.keys(_state).forEach(k => {
                const slice = sliceOf(k);
                if (slice === 'session' && !PRESERVE_SESSION_KEYS.has(k) && Object.prototype.hasOwnProperty.call(STATE_STRUCTURE, k)) return;
                // 未声明的运行时临时键（如测试注入的队列）也不跨局残留。
                if (!Object.prototype.hasOwnProperty.call(STATE_STRUCTURE, k)) return;
                preserved[k] = _state[k];
            });

            _state = freshState();
            Object.keys(preserved).forEach(k => {
                if (validateKey(k, preserved[k])) _state[k] = preserved[k];
            });

            // 确保 currentMode 有效（玩法 id 由注册表扩展；这里仅要求非空字符串）
            if (typeof _state.currentMode !== 'string' || !_state.currentMode) {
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

        /**
         * 分片访问器：新代码按语义取用，避免把整棵全局 state 当参数传。
         * get/set 会校验 key 所属分片，越界直接抛错，防止跨层误写。
         */
        function createSlice(name) {
            const assertKey = (key) => {
                if (sliceOf(key) !== name) throw new Error(`[state] ${key} 不属于 ${name} 分片`);
            };
            return {
                keys: () => Object.keys(STATE_STRUCTURE).filter(k => sliceOf(k) === name),
                get(key) { assertKey(key); return _state[key]; },
                set(key, value) { assertKey(key); return exports.set(key, value); },
                all() {
                    const out = {};
                    Object.keys(_state).forEach(k => { if (sliceOf(k) === name) out[k] = _state[k]; });
                    return out;
                }
            };
        }
        exports.settings = createSlice('settings');
        exports.progress = createSlice('progress');
        exports.session = createSlice('session');
        exports.sliceOf = sliceOf;

        /** 金币持久化 — 存储键同样只取 STATE_STRUCTURE，避免调用处拼字面量 */
        exports.saveCoins = function () {
            const key = STATE_STRUCTURE.coins.storage;
            if (!_storage.set(key, String(_state.coins || 0))) {
                console.error('[state] 金币持久化失败:', key);
            }
        };

        /** 金币操作 */
        exports.addCoins = function (delta) {
            _state.coins = (_state.coins || 0) + delta;
            exports.saveCoins();
            events.emit(events.EVENTS.COINS_CHANGE, _state.coins);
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
            if (!_storage.set(def.storage, String(value))) {
                throw new Error(`[state] 设置项持久化失败: ${key} -> ${def.storage}`);
            }
            _state[key] = value;
            events.emit(events.EVENTS.SETTING_CHANGE, { key, value });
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
            const emojiMigrated = _storage.get(EMOJI_SCALE_MIGRATION_KEY) === '1';
            Object.keys(STATE_STRUCTURE).forEach(key => {
                const def = STATE_STRUCTURE[key];
                if (!def.storage) return;
                const raw = _storage.get(def.storage);
                if (raw === null || raw === undefined) return;
                let v;
                if (def.type === 'number') v = Number(raw);
                else if (def.type === 'boolean') v = raw === 'true';
                else v = raw;
                // 飞行物大小滑块旧范围 7~14 → 新范围 8~30（默认放大一倍）：
                // 老用户本地存的是旧刻度，×2 迁移；用一次性标记避免新刻度被反复翻倍
                if (key === 'emojiScaleValue' && !emojiMigrated && v <= 14) {
                    v = Math.min(30, v * 2);
                    _storage.set(def.storage, String(v));
                }
                if (validateKey(key, v)) _state[key] = v;
            });
            if (!emojiMigrated) _storage.set(EMOJI_SCALE_MIGRATION_KEY, '1');
            // 已移除的浏览器合成音色设置：清理老用户 localStorage 残留
            ['funnytype_voice', 'funnytype_voice_zh', 'funnytype_voice_en'].forEach(k => _storage.remove(k));
        };

        /** 状态重置快捷方式 - 仅用于测试/调试 */
        exports.resetState = function () {
            _state = freshState();
        };

    });
})();