// ====== progress.js — v2.0/P1 关卡进度 + 易错词（本地）=====
// 关卡星级 / 最高分 / 通关记录 + 用户易错词本（localStorage 持久化）

(function () {
    'use strict';

    App.register('progress', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const events = App.get('events');
        const config = App.get('config');

        const KEYS = {
            stars:   'funnytype_level_stars',
            best:    'funnytype_level_best',
            cleared: 'funnytype_level_cleared',
            easy:    'funnytype_easy_words',
            mathSkills: 'funnytype_math_skills',
            mathReview: 'funnytype_math_review',
            mathDaily: 'funnytype_math_daily'
        };

        function loadMap(key) {
            const raw = utils.storageGet(key, null);
            try {
                const v = raw ? JSON.parse(raw) : null;
                return (v && typeof v === 'object') ? v : {};
            } catch (_e) { return {}; }
        }
        function saveMap(key, obj) { utils.storageSet(key, JSON.stringify(obj || {})); }

        function loadArr(key) {
            const raw = utils.storageGet(key, null);
            try {
                const v = raw ? JSON.parse(raw) : null;
                return Array.isArray(v) ? v : [];
            } catch (_e) { return []; }
        }
        function saveArr(key, arr) { utils.storageSet(key, JSON.stringify(arr || [])); }

        /** 初始化：从 localStorage 恢复进度到 state */
        exports.init = function () {
            state.set('levelStars', loadMap(KEYS.stars));
            state.set('levelBest', loadMap(KEYS.best));
            state.set('levelCleared', loadMap(KEYS.cleared));
            state.set('easyWords', loadArr(KEYS.easy));
            state.set('mathSkills', loadMap(KEYS.mathSkills));
            // 旧版错题只有摘要、没有完整题目快照，无法生成复习局，恢复时直接清理。
            const storedReview = loadArr(KEYS.mathReview);
            const mathReview = storedReview
                .filter(rec => rec && rec.question && typeof rec.question === 'object');
            if (mathReview.length !== storedReview.length) saveArr(KEYS.mathReview, mathReview);
            state.set('mathReview', mathReview);
            state.set('mathDaily', loadMap(KEYS.mathDaily));
        };

        /** 某关卡的进度状态 */
        exports.getLevelState = function (levelId) {
            const starsMap = state.get('levelStars') || {};
            const bestMap = state.get('levelBest') || {};
            const clearedMap = state.get('levelCleared') || {};
            return {
                cleared: !!(levelId && clearedMap[levelId]),
                stars: (levelId && starsMap[levelId]) || 0,
                bestScore: (levelId && bestMap[levelId]) || 0
            };
        };

        /** 星级阈值统一走 config.STAR_RULES（默认 90/70/50） */
        function starsForPercent(percent) {
            const rules = (config && config.STAR_RULES) || [
                { stars: 3, minPercent: 90 }, { stars: 2, minPercent: 70 }, { stars: 1, minPercent: 50 }
            ];
            for (let i = 0; i < rules.length; i++) { if (percent >= rules[i].minPercent) return rules[i].stars; }
            return 0;
        }
        exports.starsForPercent = starsForPercent;

        /** 记录一局结果：更新星级 / 最高分 / 通关 */
        exports.recordResult = function (levelId, result) {
            if (!levelId) return null;
            const percent = (result && result.percent) || 0;
            const stars = starsForPercent(percent);
            const starsMap = state.get('levelStars') || {};
            const bestMap = state.get('levelBest') || {};
            const clearedMap = state.get('levelCleared') || {};

            starsMap[levelId] = Math.max(starsMap[levelId] || 0, stars);
            bestMap[levelId] = Math.max(bestMap[levelId] || 0, (result && result.bestScore != null) ? result.bestScore : percent);
            const newPass = !!(result && (result.pass || (result.correctOnce != null && result.correctOnce >= (result.total || 0))));
            clearedMap[levelId] = !!clearedMap[levelId] || newPass;   // 一旦通关永久保留

            saveMap(KEYS.stars, starsMap);
            saveMap(KEYS.best, bestMap);
            saveMap(KEYS.cleared, clearedMap);
            state.set('levelStars', starsMap);
            state.set('levelBest', bestMap);
            state.set('levelCleared', clearedMap);

            events.emit(events.EVENTS.PROGRESS_UPDATE, { levelId, stars, bestScore: bestMap[levelId], cleared: !!clearedMap[levelId] });
            return { levelId, stars, bestScore: bestMap[levelId], cleared: !!clearedMap[levelId] };
        };

        /** 解锁（预留：会员付费解锁由用户体系驱动） */
        exports.unlockLevels = function (_subjectId, _categoryId, _difficulty) {
            // P1：本地演示 — 按难度阈值的关卡默认可玩；付费解锁逻辑留待 user/tier 阶段
            return true;
        };

        /** 添加用户易错词 */
        exports.addEasyWord = function (word) {
            const list = state.get('easyWords') || [];
            if (!word) return false;
            const w = String(word);
            if (list.includes(w)) return false;
            list.push(w);
            saveArr(KEYS.easy, list);
            state.set('easyWords', list);
            events.emit(events.EVENTS.PROGRESS_EASYWORD, { word });
            return true;
        };

        /** 移除用户易错词 */
        exports.removeEasyWord = function (word) {
            const list = (state.get('easyWords') || []).filter(w => w !== word);
            saveArr(KEYS.easy, list);
            state.set('easyWords', list);
            return list;
        };

        exports.getEasyWords = function () { return state.get('easyWords') || []; };

        // ===== 数学：技能掌握度 + 错题复习队列（P1）=====

        /** 记录一次数学作答，更新技能统计 */
        exports.recordMathAnswer = function (question, correct, errorTag, elapsedMs) {
            if (!question) return;
            const skill = question.skill || 'add';
            const map = state.get('mathSkills') || {};
            const rec = map[skill] || { seen: 0, correct: 0, wrong: 0, totalMs: 0, lastAt: 0 };
            rec.seen += 1;
            if (correct) rec.correct += 1; else rec.wrong += 1;
            const ms = Number(elapsedMs);
            if (isFinite(ms) && ms > 0) rec.totalMs += ms;
            rec.lastAt = Date.now();
            map[skill] = rec;
            saveMap(KEYS.mathSkills, map);
            state.set('mathSkills', map);
            return rec;
        };

        /** 把错题加入复习队列；同题重复错误只累加次数并刷新到期时间 */
        exports.addMathReview = function (question, errorTag, intervalMs) {
            if (!question) return null;
            const list = (state.get('mathReview') || []).slice();
            // 用稳定 key 去重：同一类题反复错只刷新到期时间，不让队列膨胀
            const id = question.key || question.id || question.prompt || question.text || '';
            if (!id) return null;
            const delay = Number(intervalMs) > 0 ? Number(intervalMs) : 10 * 60 * 1000;
            const dueAt = Date.now() + delay;
            const idx = list.findIndex(it => it && it.id === id);
            if (idx >= 0) {
                list[idx].wrongCount = (list[idx].wrongCount || 1) + 1;
                list[idx].dueAt = dueAt;
                list[idx].question = question;
                if (errorTag) list[idx].errorTag = errorTag;
            } else {
                list.push({
                    id,
                    key: question.key || '',
                    prompt: question.prompt || question.text || '',
                    answer: question.answer || '',
                    skill: question.skill || 'add',
                    level: question.level || 1,
                    errorTag: errorTag || '',
                    wrongCount: 1,
                    dueAt,
                    createdAt: Date.now(),
                    // 快照整题，复习时无需重新猜选项，保证错题原样出现
                    question
                });
            }
            const capped = list.slice(-50);
            saveArr(KEYS.mathReview, capped);
            state.set('mathReview', capped);
            return capped;
        };

        /** 错题复习答对后移出队列；答错则保留并重新排期 */
        exports.resolveMathReview = function (id, correct) {
            if (!id) return null;
            let list = (state.get('mathReview') || []).slice();
            if (correct) {
                list = list.filter(it => it && it.id !== id);
            } else {
                const idx = list.findIndex(it => it && it.id === id);
                if (idx >= 0) {
                    list[idx].wrongCount = (list[idx].wrongCount || 1) + 1;
                    list[idx].dueAt = Date.now() + 10 * 60 * 1000;
                }
            }
            saveArr(KEYS.mathReview, list);
            state.set('mathReview', list);
            return list;
        };

        exports.getMathSkills = function () { return state.get('mathSkills') || {}; };
        exports.getMathReview = function () { return state.get('mathReview') || []; };
        exports.getMathReviewCount = function () {
            return exports.getMathReview().filter(rec => rec && rec.question).length;
        };

        // ===== 每日挑战：同一天复用同一套题，只和自己比 =====
        exports.getMathDaily = function (date) {
            const all = state.get('mathDaily') || {};
            return (date && all[date]) ? all[date] : null;
        };
        exports.saveMathDaily = function (date, questions) {
            if (!date || !Array.isArray(questions) || !questions.length) return null;
            const all = Object.assign({}, state.get('mathDaily') || {});
            all[date] = { date, questions, createdAt: Date.now() };
            saveMap(KEYS.mathDaily, all);
            state.set('mathDaily', all);
            return all[date];
        };
        exports.recordMathDailyResult = function (date, result) {
            if (!date) return null;
            const all = Object.assign({}, state.get('mathDaily') || {});
            const rec = all[date] || { date, questions: [] };
            const percent = Math.max(0, Math.min(100, Number(result && result.percent) || 0));
            rec.lastPercent = percent;
            rec.bestPercent = Math.max(Number(rec.bestPercent) || 0, percent);
            rec.lastStars = (typeof exports.starsForPercent === 'function')
                ? exports.starsForPercent(percent) : 0;
            rec.bestStars = Math.max(Number(rec.bestStars) || 0, rec.lastStars);
            rec.completed = true;
            rec.completedAt = Date.now();
            all[date] = rec;
            saveMap(KEYS.mathDaily, all);
            state.set('mathDaily', all);
            return rec;
        };

        // 兼容旧全局
        window.progress = exports;

    });
})();
