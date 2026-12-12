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
        let _order = null;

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
            if (!topic) return false;
            if (topic.playMode === 'static-order') return true;
            // 与领域解析保持一致：优先使用主题自身语言，避免跨语言批量解析时误判。
            if ((topic.lang || state.get('language')) === 'en') return topic.type === 'sentence';
            if (topic.type === 'phrase') return true;
            // 词库按难度重排后，首个词可能是单字；只要批内有多字词就仍按拼句处理。
            if (topic.type === 'word' && topic.items && Array.isArray(topic.items)
                && topic.items.some(it => String(it.text || '').length >= 2)) return true;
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
            // 数学题由 math 内核处理，静态点选/排序不接管
            if (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math') return null;
            // 拼词语专属内核，静态点选/排序不接管
            if (topic.playType === 'word-pair' || topic.type === 'word-pair') return null;
            register();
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
            // 配对型需要“提示字→答案字”的语义，保留原 match 内核
            if (topic.type === 'pair') return null;
            return MODES['static-find'];
        }

        /** 学词语按整词出卡（中文一行、整串拼音下一行）；学汉字/古诗仍按字拆 */
        function isWordTopic() {
            const t = state.get('currentTopic');
            return !!(t && t.id === 'zh-words');
        }
        function wordPinyin(item) {
            return [String((item && item.pinyin) || '').trim()];
        }

        /** 按语言 / 空格把整条内容拆成 token；英文无空格词再按词块拆，绝不逐字母 */
        function splitTokens(text) {
            const raw = String(text || '').trim();
            if (!raw) return [];
            if (isWordTopic()) return [raw];
            if (state.get('language') === 'en') {
                const modes = App.get('modes');
                const chunk = (modes && typeof modes.splitEnglishChunks === 'function')
                    ? modes.splitEnglishChunks : (w => [w]);
                const out = [];
                raw.split(/\s+/).filter(Boolean).forEach(w => out.push(...chunk(w)));
                return out;
            }
            if (/\s/.test(raw)) return raw.split(/\s+/).filter(Boolean);
            return Array.from(raw);
        }

        /** 目标显示文本 — 统一委托 modes.displayTextFor（字母随机/单词小写/中文繁体同一套规则） */
        function targetText(item) {
            const modes = App.get('modes');
            if (modes && typeof modes.displayTextFor === 'function') return modes.displayTextFor(item);
            return (item && item.text) || '';
        }

        /** 竖屏「学词语」静态单词题：六个 token 更易对称排版；只用干扰项补足，不减答案。 */
        function preferSixWordTokens() {
            const currentTopic = state.get('currentTopic') || {};
            return currentTopic.id === 'zh-words'
                && state.get('currentMode') === 'static-order'
                && state.get('orderedStyle') !== 'dynamic'
                && typeof window !== 'undefined'
                && App.get('layout').isPortrait(window);
        }

        /** 构建一条排序题：答案 token（按序）+ 少量干扰 token */
        function buildOrderData(target, topic) {
            // 古诗：整首按句推进（每句单独一板），不是把整首诗一次性打乱
            if (isPoemItem(target)) return buildPoemOrderData(target, topic);

            // 本题形态（简/繁）由 displayTextFor 一次决定，tokens 与干扰项全部用同一形态
            const text = String(targetText(target));
            const tokens = splitTokens(text);
            const modes = App.get('modes');
            const pinyins = isWordTopic()
                ? wordPinyin(target)
                : ((modes && typeof modes.alignPinyins === 'function')
                    ? modes.alignPinyins(text, target && target.pinyin)
                    : tokens.map(() => ''));

            // 干扰 token 池：来自同主题其它内容，排除本条已含的 token
            const inTarget = new Set(tokens.map(t => String(t).toLowerCase()));
            const pool = [];
            const seen = new Set();
            ((topic && topic.items) || []).forEach(it => {
                if (!it || it.text === (target && target.text)) return;
                const dtext = targetText(it);
                const ts = splitTokens(dtext);
                const pys = isWordTopic()
                    ? wordPinyin(it)
                    : ((modes && typeof modes.alignPinyins === 'function')
                        ? modes.alignPinyins(dtext, it.pinyin) : ts.map(() => ''));
                ts.forEach((c, i) => {
                    const key = String(c).toLowerCase();
                    if (inTarget.has(key) || seen.has(key)) return;
                    seen.add(key);
                    pool.push({ text: String(c), pinyin: pys[i] || '' });
                });
            });
            utils.shuffle(pool);

            // 总 token 上限 10，保证小屏也能摆得下；竖屏学词语静态题在可补足时优先凑成 6 个。
            const room = Math.max(0, 10 - tokens.length);
            const preferSix = preferSixWordTokens();
            const count = preferSix
                ? Math.min(Math.max(0, 6 - tokens.length), room, pool.length)
                : Math.min(3, Math.max(1, Math.ceil(tokens.length / 2)), room, pool.length);
            const distractors = pool.slice(0, count);

            return {
                targetText: text,
                expected: tokens,
                expectedPinyins: pinyins,
                distractors
            };
        }

        // =============== 古诗：整首按句推进 ===============
        /** 是否为「完整诗作」条目（data.js 中带 lines 数组） */
        function isPoemItem(item) {
            return !!(item && Array.isArray(item.lines) && item.lines.length > 0);
        }

        /**
         * 逐句拆出显示文本 / token / 拼音。
         * 显示形态从 displayTextFor(整首) 按「。」切分，保证与题面、朗读的简繁形态一致。
         */
        function poemLineDefs(item) {
            const modes = App.get('modes');
            const full = String(targetText(item));
            const parts = full.split(/[。！？\n]+/).map(s => s.trim()).filter(Boolean);
            return item.lines.map((rawLine, i) => {
                const text = parts[i] || String(rawLine || '').trim();
                const tokens = Array.from(text);
                const py = Array.isArray(item.pinyins) ? (item.pinyins[i] || '') : '';
                const pinyins = (modes && typeof modes.alignPinyins === 'function')
                    ? modes.alignPinyins(text, py)
                    : tokens.map(() => '');
                return { text, tokens, pinyins };
            });
        }

        /** 古诗干扰字：来自其它诗作，排除本首全部用字，避免后续句的字提前出现 */
        function buildPoemDistractors(topic, target, lineDef, avoidChars) {
            const modes = App.get('modes');
            const pool = [];
            const seen = new Set();
            const pushTokens = (tokens, pinyins) => {
                tokens.forEach((c, i) => {
                    const key = String(c).toLowerCase();
                    if (avoidChars.has(key) || seen.has(key)) return;
                    seen.add(key);
                    pool.push({ text: String(c), pinyin: pinyins[i] || '' });
                });
            };
            ((topic && topic.items) || []).forEach(it => {
                if (!it || it === target || (target && it.text === target.text)) return;
                if (isPoemItem(it)) {
                    poemLineDefs(it).forEach(def => pushTokens(def.tokens, def.pinyins));
                    return;
                }
                const dtext = targetText(it);
                const ts = splitTokens(dtext);
                const pys = isWordTopic()
                    ? wordPinyin(it)
                    : ((modes && typeof modes.alignPinyins === 'function')
                        ? modes.alignPinyins(dtext, it.pinyin) : ts.map(() => ''));
                pushTokens(ts, pys);
            });
            utils.shuffle(pool);
            const room = Math.max(0, 10 - lineDef.tokens.length);
            const count = Math.min(3, Math.max(1, Math.ceil(lineDef.tokens.length / 2)), room, pool.length);
            return pool.slice(0, count);
        }

        function buildPoemOrderData(target, topic) {
            const lines = poemLineDefs(target);
            const poemChars = new Set();
            lines.forEach(l => l.tokens.forEach(c => poemChars.add(String(c).toLowerCase())));
            const first = lines[0];
            return {
                isPoem: true,
                title: target.title || '',
                author: target.author || '',
                targetText: String(targetText(target)),
                lines,
                lineIdx: 0,
                done: false,
                topic,
                targetItem: target,
                poemChars: Array.from(poemChars),
                expected: first.tokens.slice(),
                expectedPinyins: first.pinyins.slice(),
                distractors: buildPoemDistractors(topic, target, first, poemChars)
            };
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
                    const staticModes = App.get('staticModes');
                    const tap = !!(staticModes && typeof staticModes.isTapStyle === 'function' && staticModes.isTapStyle());
                    return tap ? '👆 依次点泡泡 · 按顺序拼句' : '🧩 拖拽排序 · 按顺序拖进方框';
                }
            },
            speech: { strategy: 'idiom', beforeNext: 'idiom' },
            layout: { fit: 'order', reflow: 'staticOrder', hintRelayout: 'order' },
            detect() { return false; },
            init(target, topic) {
                _order = buildOrderData(target, topic);
                state.set('targetSpawnMiss', 0);
                state.set('phraseNextIdx', 0);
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
        exports.getOrderData = function () { return _order; };
        exports.clearOrderData = function () { _order = null; };
        /**
         * 推进到下一句：返回 true 表示整首（或非诗条目）已完成，调用方应走完成结算；
         * 返回 false 表示只是锁定当前句，调用方应重建面板展示下一句。
         */
        exports.advanceLine = function () {
            const order = _order;
            if (!order || !order.isPoem) return true;
            if (order.done) return true;
            if (order.lineIdx + 1 >= order.lines.length) {
                order.lineIdx = order.lines.length;
                order.done = true;
                return true;
            }
            order.lineIdx += 1;
            const line = order.lines[order.lineIdx];
            order.expected = line.tokens.slice();
            order.expectedPinyins = line.pinyins.slice();
            order.distractors = buildPoemDistractors(
                order.topic, order.targetItem, line, new Set(order.poemChars || [])
            );
            return false;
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
