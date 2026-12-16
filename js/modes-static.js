// ====== modes-static.js — 静态玩法内核（静态点选 / 静态拖拽排序）======
// 与动态流水线并列，不改动 find/build/match 的判定语义：
//   static-find  静态点选：一批固定泡泡，必含目标；点对只收走命中卡，下一批淡入时旧批次短暂保留
//   static-order 静态排序：把散落的 token 拖进预设槽位，顺序完全一致才算过关
// 该模块只做“出题数据 + 命中判定”，具体摆放 / 拖拽 / 换题交接由 js/static-layout.js 负责。

(function () {
    'use strict';

    App.register('staticModes', function (exports, App) {
        const state = App.get('state');
        const utils = App.get('utils');

        const MODES = {};
        let _registered = false;

        /** 把静态内核注册进 modes 的统一注册表（幂等） */
        function register() {
            if (_registered) return;
            const modes = App.get('modes');
            if (modes && typeof modes.registerMode === 'function') {
                modes.registerMode(MODES['static-find']);
                modes.registerMode(MODES['static-order']);
                _registered = true;
            }
        }

        /** 内容是否属于“有序内容”（需要按顺序排列） */
        function isOrderedTopic(topic) {
            const core = typeof window !== 'undefined' ? window.__gameplayCore : null;
            if (core && typeof core.isOrderedTopic === 'function') {
                const lang = topic.lang || state.get('language');
                return core.isOrderedTopic(topic, lang);
            }
            // 领域门面不可用时直接拒绝接管，避免维护第二份主题分类规则。
            return false;
        }

        /**
         * 玩法解析：返回静态内核，或 null 表示继续走动态内核。
         * - 有序拼合类主题（古诗/日常口语/成语/词语）：由游戏内「呈现方式」决定，
         *   点击/拖拽 → static-order，动态 → null（交给 build 动态流水线）；
         * - 其余主题：沿用菜单里的全局动态/静态开关。
         */
        function resolve(topic) {
            if (!topic) return null;
            register();
            // 主题分类由领域层统一裁决，运行时不再重复拼 type / generator / playType 判断。
            const core = typeof window !== 'undefined' ? window.__gameplayCore : null;
            const lang = topic.lang || state.get('language');
            const kind = core && typeof core.classifyTopic === 'function'
                ? core.classifyTopic(topic, lang)
                : null;
            if (!kind) return null;   // 领域核心缺失时拒绝接管，避免第二套分类规则
            if (kind !== 'find' && kind !== 'ordered') return null;
            // 战斗机模式只走动态输入通道：静态玩法在此让位，
            // 避免开局后 fighterMode 被 pickNewTarget 静默关闭。
            if (state.get('fighterMode')) return null;
            if (isOrderedTopic(topic)) {
                const style = state.get('orderedStyle') || 'tap';
                if (style === 'dynamic') return null;
                // 呈现方式与 static-layout 的点选/拖拽实现一一对应，不另写一套
                state.set('staticOrderStyle', style === 'drag' ? 'drag' : 'tap');
                return MODES['static-order'];
            }
            // 玩家未开启静态玩法 → 保持原动态流水线
            if (state.get('playStyle') !== 'static') return null;
            return MODES['static-find'];
        }

        /** 学词语按整词出卡（中文一行、整串拼音下一行）；学汉字/古诗仍按字拆 */
        function isWordTopic() {
            const t = state.get('currentTopic');
            return !!(t && t.id === 'zh-words');
        }

        function orderedOptions() {
            return {
                language: state.get('language'),
                wholeWord: isWordTopic(),
                chunkEnglishWords: true,
                alignAllPinyins: true,
                lowercaseCandidates: true,
                poemCandidates: true,
                displayText: targetText,
                prepareLine
            };
        }

        /** 按语言 / 空格把整条内容拆成 token；英文无空格词再按词块拆，绝不逐字母 */
        function splitTokens(text) {
            return App.get('orderedRound').splitTokens(text, orderedOptions());
        }

        /** 目标显示文本 — 统一委托 modes.displayTextFor（字母随机/单词小写/中文繁体同一套规则） */
        function targetText(item) {
            const modes = App.get('modes');
            if (modes && typeof modes.displayTextFor === 'function') return modes.displayTextFor(item);
            return (item && item.text) || '';
        }

        const MIN_DISTRACTORS = 2;
        const SHORT_FILL_TOTAL = 6;
        const MAX_ORDER_TOKENS = 12;

        /**
         * 静态拼句候选数：短句补到 6 个，长句也至少保留 2 个干扰项，总数最多 12。
         * 屏幕放不下时由布局层裁掉干扰项，绝不裁答案。
         */
        function distractorCount(tokenCount, available, room = Math.max(0, MAX_ORDER_TOKENS - tokenCount)) {
            const wanted = Math.max(MIN_DISTRACTORS, SHORT_FILL_TOTAL - tokenCount);
            return Math.min(wanted, room, available);
        }
        exports.distractorCount = distractorCount;

        /** 按当前句长度选择干扰项；候选生成与诗句排除规则由 orderedRound 负责。 */
        function prepareLine(session) {
            utils.shuffle(session.candidates);
            const tokenCount = session.expected.length;
            const count = distractorCount(tokenCount, session.candidates.length);
            session.distractors = session.candidates.slice(0, count);
        }

        /** 构建一条排序题：答案 token（按序）+ 少量干扰 token */
        function buildOrderData(target, topic) {
            const session = App.get('orderedRound').create(target, topic, orderedOptions());
            // 布局层旧字段仍指向当前题目；进度与行数据只有 orderedRound 一份。
            session.targetItem = target;
            return session;
        }

        // =============== static-find：静态点选 ===============
        MODES['static-find'] = {
            id: 'static-find',
            label: '静态点选',
            runner: 'static',
            presentation: { hideLabel: true, hint: '🫧 静态点选 · 点出听到的' },
            layout: { reflow: 'staticFind', hintRelayout: 'staticFind' },
            detect() { return false; },
            init() { state.set('targetSpawnMiss', 0); },
            // 静态模式不参与持续生成；布局层一次铺满整批
            pickSpawn() { return null; },
            getDisplayText(item) {
                const modes = App.get('modes');
                return (modes && modes.findDisplayText) ? modes.findDisplayText(item) : (item && item.text) || '';
            },
            shouldSkipEmoji() { return false; },
            applyItemMetadata() {},
            handleClick(el, item, displayText) {
                const modes = App.get('modes');
                const target = state.get('currentTarget');
                if (!target) return modes.verdict(modes.VERDICT.IGNORE);
                if (utils.sameText(displayText, targetText(target))) {
                    return modes.verdict(modes.VERDICT.CORRECT);
                }
                // 点错由静态布局层做“保留整批”的失败反馈
                return modes.verdict(modes.VERDICT.WRONG, {
                    handler: (element) => App.get('staticLayout')?.showWrong?.(element)
                });
            },
            handleMissed() {}
        };

        // =============== static-order：静态拖拽排序 ===============
        MODES['static-order'] = {
            id: 'static-order',
            label: '拖拽排序',
            runner: 'static',
            presentation: {
                label: '',
                hint() {
                    return state.get('staticOrderStyle') === 'tap'
                        ? '👆 依次点泡泡 · 按顺序拼句'
                        : '🧩 拖拽排序 · 按顺序拖进方框';
                }
            },
            speech: { strategy: 'idiom', beforeNext: 'idiom' },
            layout: { fit: 'order', reflow: 'staticOrder', hintRelayout: 'order' },
            detect() { return false; },
            init(target, topic) {
                buildOrderData(target, topic);
                state.set('targetSpawnMiss', 0);
            },
            pickSpawn() { return null; },
            getDisplayText(item) { return targetText(item); },
            shouldSkipEmoji() { return true; },
            applyItemMetadata() {},
            handleClick() {
                const modes = App.get('modes');
                return modes.verdict(modes.VERDICT.IGNORE);
            },
            handleMissed() {}
        };

        // =============== 对外 API ===============
        exports.resolve = resolve;
        exports.splitTokens = splitTokens;
        exports.isOrderedTopic = isOrderedTopic;
        exports.getOrderData = function () { return App.get('orderedRound').current(); };
        exports.clearOrderData = function () { App.get('orderedRound').clear(); };
        /** 推进到下一句：true 表示整首完成，false 表示只重建当前句面板。 */
        exports.advanceLine = function () {
            return App.get('orderedRound').advanceLine();
        };
        /** 静态拼句操作方式：drag=拖进方框（原有）；tap=依次点击泡泡拼句 */
        exports.isTapStyle = function () { return state.get('staticOrderStyle') === 'tap'; };

        // ====== 反向注册：modes.resolveMode 不再主动 App.get('staticModes')，
        // 改成通过 _staticResolver 回调拿到本模块的 resolve 结果。
        const modes = App.get('modes');
        if (modes && typeof modes.registerStaticResolver === 'function') {
            modes.registerStaticResolver(resolve);
        }

    });
})();
