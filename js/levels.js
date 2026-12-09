// ====== levels.js — 关卡档位的唯一推导/构建入口 ======
// 菜单卡片、游戏内「级数」选择、重开本关、config.LEVELS 的 manifest 重建
// 都从这里取数据，避免 ui.js / game.js / app.ts 各维护一套级数规则。

(function () {
    'use strict';

    App.register('levels', function (exports, App) {
        const config = App.get('config');
        const state = App.get('state');
        const utils = App.get('utils');

        function topicLang(topic) {
            return (topic && topic.lang) || utils.langFromId(topic && topic.id) || state.get('language') || 'zh';
        }

        function topicKey(topic) {
            return (topic && topic.key) || utils.keyFromId(topic && topic.id, topicLang(topic));
        }

        function topicId(topic) {
            return (topic && topic.id) || `${topicLang(topic)}-${topicKey(topic)}`;
        }

        function getMeta(topic) {
            if (!window.DataLoader || typeof window.DataLoader.getTopicMeta !== 'function') return null;
            try {
                return window.DataLoader.getTopicMeta(topicLang(topic), topicKey(topic));
            } catch (e) {
                return null;
            }
        }

        function randomOption(topic) {
            const id = topicId(topic);
            return {
                label: '🎲 随机',
                random: true,
                level: { random: true, levelId: `${id}-lv0-random`, categoryId: id }
            };
        }

        /** 数学主题：级数直接来自 mathLevels / levels，不依赖 config.LEVELS */
        function mathOptions(topic) {
            const id = topicId(topic);
            const src = (Array.isArray(topic.mathLevels) && topic.mathLevels.length)
                ? topic.mathLevels
                : (Array.isArray(topic.levels) ? topic.levels : []);
            const out = src.map(lv => {
                const n = Number(lv.level) || 1;
                // 优先用 anchor（如"乘法口诀 1–9"），其次 name，最后才回退"第N级"
                const niceName = lv.anchor || lv.name || `第${n}级`;
                return {
                    label: niceName,
                    level: {
                        levelId: `${id}-lv${n}`,
                        categoryId: id,
                        difficulty: n,
                        manifestLevel: n,
                        levelName: lv.name || lv.anchor || ''
                    }
                };
            });
            if (out.length > 1) out.push(randomOption(topic));
            return out;
        }

        /** 普通主题：manifest 年级档位 → config.LEVELS → manifest 总数兜底 */
        function normalOptions(topic) {
            const id = topicId(topic);
            const meta = getMeta(topic);
            const src = meta && Array.isArray(meta.levels) ? meta.levels : null;
            // 累计词池看 sliceTo；独立分级文件 / 技能阶梯看 grade。两类都按 manifest 真实年级档位建 picker。
            const graded = src && src.length > 1 && src.some(l => l.sliceTo != null || l.grade);
            let levels = [];

            if (graded) {
                levels = src.map((lv, i) => ({
                    levelId: `${id}-lv${lv.level || i + 1}`,
                    categoryId: id,
                    difficulty: lv.level || i + 1,
                    manifestLevel: lv.level || i + 1,
                    levelName: lv.anchor || lv.name || '',
                    targetTotal: config.TARGET_TOTAL,
                    passRate: config.PASS_RATE,
                    speedLevel: 3,
                    skinId: 'default',
                    soundPackId: 'classic',
                    mode: 'find'
                }));
            }

            if (!levels.length) {
                levels = (config.LEVELS || [])
                    .filter(l => l.categoryId === id)
                    .sort((a, b) => (Number(a.difficulty) || 1) - (Number(b.difficulty) || 1));
            }

            if (!levels.length && meta) {
                const total = meta.totalLevels || 1;
                const metaLevels = Array.isArray(meta.levels) ? meta.levels : null;
                levels = Array.from({ length: total }, (_, i) => ({
                    levelId: `${id}-lv${i + 1}`,
                    categoryId: id,
                    difficulty: i + 1,
                    manifestLevel: i + 1,
                    targetTotal: config.TARGET_TOTAL,
                    passRate: config.PASS_RATE,
                    speedLevel: 3,
                    skinId: 'default',
                    soundPackId: 'classic',
                    mode: 'find',
                    levelName: metaLevels && metaLevels[i] ? (metaLevels[i].anchor || metaLevels[i].name || '') : ''
                }));
            }

            const out = levels.map((level, i) => {
                const n = Number(level.difficulty) || i + 1;
                return {
                    label: level.levelName || `第${n}级`,
                    level
                };
            });

            // en-alphabet 第 3 级已经是「随机」，不要再追加第 4 个应用随机；
            // 其它主题仅当真实级数 > 1 时追加随机。
            if (out.length > 1 && !topic.noAppRandom && id !== 'en-alphabet') {
                out.push(randomOption(topic));
            }
            return out;
        }

        /** 当前主题的全部档位：[{label, level?, random?}]，随机档永远在末尾 */
        exports.optionsFor = function (topic) {
            if (!topic) return [];
            const options = topic.generator === 'math' ? mathOptions(topic) : normalOptions(topic);
            // Level packages may declare access.minTier; framework filters by user tier.
            const access = App.get('access');
            if (!access) return options;
            return options.filter(o => !o.level || access.canUse(o.level));
        };

        /** 从菜单进入主题时使用第一档（非随机） */
        exports.entryLevelFor = function (topic) {
            const options = exports.optionsFor(topic);
            if (!options.length) return null;
            const first = options.find(o => !o.random) || options[0];
            return first ? first.level : null;
        };

        /** 按 levelId 找档位；兼容随机档的 -lv0-random 约定 */
        exports.findOption = function (topic, levelId) {
            const id = String(levelId || '');
            const options = exports.optionsFor(topic);
            return options.find(o => {
                const target = o.random
                    ? `${topicId(topic)}-lv0-random`
                    : (o.level && o.level.levelId);
                return target === id;
            }) || null;
        };

        /** 切换玩法 / 重开本关时还原当前档位；找不到时回退第一档 */
        exports.restartLevelFor = function (topic, levelId) {
            const option = exports.findOption(topic, levelId);
            return option ? option.level : exports.entryLevelFor(topic);
        };

        function scaledTargetTotal(base, level, vocabSize, minTotal) {
            const min = Number(minTotal) || Number(config.MIN_TARGET_TOTAL) || 20;
            const b = Number(base) || min;
            const lv = Number(level) || 1;
            const cap = Number(vocabSize) || 10;
            const scaled = b + (lv - 1) * 2;
            return Math.max(min, b, Math.min(scaled, Math.max(b, cap)));
        }

        /**
         * 用 manifest 重建 config.LEVELS：主题真实级数、每级词量、题量与默认玩法。
         * 由 App.init 在 state.init 之后、ui.init 之前调用一次。
         */
        exports.rebuildFromManifest = function (targetConfig) {
            const cfg = targetConfig || config;
            const DL = window.DataLoader;
            if (!cfg || !DL || typeof DL.listTopics !== 'function') return;
            const minTotal = Number(cfg.MIN_TARGET_TOTAL) || 20;
            const DEFAULTS = {
                mode: 'find', speedLevel: 3, skinId: 'default', soundPackId: 'classic',
                passRate: 0.9, targetTotal: minTotal
            };
            const baseDefaults = (cfg.LEVELS || []).reduce((acc, l) => {
                acc[l.categoryId] = acc[l.categoryId] || l;
                return acc;
            }, {});
            const out = [];

            for (const lang of ['zh', 'en']) {
                let topics = [];
                try {
                    topics = DL.listTopics(lang) || [];
                } catch (e) {
                    topics = [];
                }
                for (const t of topics) {
                    const id = t.id || `${lang}-${t.key}`;
                    const def = baseDefaults[id] || DEFAULTS;
                    const levels = (t.levels && t.levels.length) ? t.levels : [{ level: 1 }];
                    for (const lv of levels) {
                        const n = (lv.level != null) ? lv.level : 1;
                        const vocabSize = lv.count || def.vocabSize || 10;
                        const baseTotal = def.targetTotal || DEFAULTS.targetTotal;
                        const targetTotal = scaledTargetTotal(baseTotal, n, vocabSize, minTotal);
                        out.push({
                            ...def,
                            levelId: `${id}-lv${n}`,
                            subjectId: def.subjectId || 'language',
                            categoryId: id,
                            difficulty: n,
                            manifestLevel: n,
                            levelName: lv.name || '',
                            vocabSize,
                            targetTotal,
                            passRate: def.passRate != null ? def.passRate : DEFAULTS.passRate,
                            speedLevel: def.speedLevel || DEFAULTS.speedLevel,
                            skinId: def.skinId || DEFAULTS.skinId,
                            soundPackId: def.soundPackId || DEFAULTS.soundPackId,
                            mode: def.mode || DEFAULTS.mode,
                            hintEffect: lv.hintEffect || def.hintEffect || undefined
                        });
                    }
                }
            }
            if (out.length) cfg.LEVELS = out;
        };
    });
})();
