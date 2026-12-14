// ====== hints.js — 题面提示（hint）显隐与定时的独立子系统 ======
// 从 game.js 搬出；game 仅保留 `showHint / hideHint / currentLevelNumber` 门面转发。
// 不依赖 game：静态重排 / 拼句定位在回调里惰性 App.get。

(function () {
    'use strict';

    App.register('hints', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const actions = App.get('gameActions');

        function presentation() {
            return App.get('modes')?.getCapability?.('presentation') || {};
        }

        function layoutCapability() {
            return App.get('modes')?.getCapability?.('layout') || {};
        }

        /** 提示出现后，只淡化文字；不删除提示框、槽位或重听按钮。 */
        const HINT_EFFECT_MODES = ['off', 'hide-text', 'translucent'];
        // 儿童默认不淡化题面：10 岁以下孩子需要一直看得见题目。
        // 想要"听写"效果可在设置里改成 hide-text / translucent。
        const HINT_EFFECT_DEFAULT = 'off';
        const HINT_EFFECT_DELAY_MS = 1500;

        let _hintTimer = null;
        let _staticOrderSettle = null;
        // 用户在本局手动点隐藏后，后续换题不再自动弹出提示（只听语音）
        let _userDismissedForSession = false;

        /** 拼句常显题面显隐/字体加载会改变高度：先按高度预算重测题面，再重排候选区。 */
        function settleStaticOrder() {
            actions.run('fitTargetText');
            App.get('staticLayout')?.relayout?.();
        }

        function validHintEffect(value) {
            return HINT_EFFECT_MODES.includes(value) ? value : null;
        }

        function currentLevelId() {
            return String(state.get('currentLevelId') || '');
        }

        function readLevelOverrides() {
            try {
                const raw = state.get('hintEffectByLevel');
                const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
                return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
            } catch (e) {
                return {};
            }
        }

        function currentLevelConfig() {
            const id = currentLevelId();
            const config = App.get('config') || {};
            return (config.LEVELS || []).find(level => level && level.levelId === id) || null;
        }

        /** 每级覆盖 → 级别配置 → 全局设置 → 默认 hide-text。 */
        function hintEffectForCurrentLevel() {
            const id = currentLevelId();
            const overrides = readLevelOverrides();
            const perLevel = id && overrides[id] !== 'inherit' ? validHintEffect(overrides[id]) : null;
            if (perLevel) return perLevel;
            const level = currentLevelConfig();
            const fromLevel = level ? validHintEffect(level.hintEffect) : null;
            if (fromLevel) return fromLevel;
            return validHintEffect(state.get('hintEffect')) || HINT_EFFECT_DEFAULT;
        }

        function hintEffectDelayMs() {
            const n = Number(state.get('hintEffectDelayMs'));
            if (!isFinite(n)) return HINT_EFFECT_DELAY_MS;
            return Math.max(500, Math.min(10000, n));
        }

        function targetDisplay() { return utils.$('target-display'); }

        function phraseSourceHint() {
            const panel = utils.$('phrase-slot-panel');
            return panel && panel.querySelector ? panel.querySelector('.phrase-source-hint') : null;
        }

        /** 模式可声明提示根节点选择器；默认使用 `.target-display`。 */
        function hintRoot() {
            const rootSelector = presentation().hintRoot;
            if (rootSelector === 'phrase-source') return phraseSourceHint() || targetDisplay();
            if (typeof rootSelector === 'function') {
                return rootSelector({ targetDisplay, phraseSourceHint }) || targetDisplay();
            }
            return targetDisplay();
        }

        function resetHintRoot(root) {
            if (!root || !root.classList) return;
            root.classList.remove('hint-hidden', 'hint-translucent');
        }

        function clearAllHintState() {
            resetHintRoot(targetDisplay());
            resetHintRoot(phraseSourceHint());
            // 自定义挂载玩法可能使用独立提示节点，恢复时必须覆盖当前 hintRoot。
            resetHintRoot(hintRoot());
        }

        /** 当前级数（用于提示词策略）；随机视为高级 */
        function currentLevelNumber(topic, levelId) {
            const t = topic || {};
            if (t.random) return 999;
            const id = levelId || '';
            const m = id.match(/-lv(\d+)$/i);
            if (m) return parseInt(m[1], 10) || 1;
            if (t.manifestLevel) return Number(t.manifestLevel) || 1;
            if (t.level) return Number(t.level) || 1;
            return 1;
        }

        function currentLevelNumberForGame() {
            return currentLevelNumber(state.get('currentTopic') || {}, state.get('currentLevelId') || '');
        }

        /** 三级以后默认隐藏；题面常显开启时由 shouldShowHintAlways 覆盖；随机级按高级处理。 */
        function isHintBlockedByLevel() {
            return currentLevelNumberForGame() >= 3;
        }

        /** 题面常显：开启后所有级数都保持题面可见。 */
        function shouldShowHintAlways() {
            return !!state.get('showHintAlways');
        }

        /** 左上角题面统一夹回安全视口；横屏 / 竖屏 / 动态 / 静态共用。 */
        function clampTargetDisplay() {
            const td = utils.$('target-display');
            if (!td || !td.classList || !td.style || typeof td.getBoundingClientRect !== 'function') return;
            if (typeof td.classList.contains === 'function' && td.classList.contains('hint-hidden')) return;
            const layout = App.get('layout');
            if (!layout || typeof layout.shiftRectIntoView !== 'function') return;
            td.style.translate = '';
            const rect = td.getBoundingClientRect();
            if (!(rect.width > 0 && rect.height > 0)) return;
            const shift = layout.shiftRectIntoView(rect, {
                left: 0,
                top: 0,
                width: window.innerWidth,
                height: window.innerHeight,
            }, 4);
            if (shift.dx || shift.dy) {
                td.style.translate = `${shift.dx.toFixed(1)}px ${shift.dy.toFixed(1)}px`;
            }
        }

        function relayout() {
            const hintRelayout = layoutCapability().hintRelayout;
            // 拼词语的换题按钮在题面之后显示；等按钮就位、提示恢复可见后再测一次完整宽度。
            if (state.get('currentMode') === 'pair-word') {
                requestAnimationFrame(() => actions.run('fitTargetText'));
            }
            if (hintRelayout === 'order') {
                // 常显题面显隐/字体加载会改变高度：先按高度预算重测题面，再重排候选区。
                // 题面在显示后可能因字体/换行继续变高（见 probe），需要一次延迟补偿。
                const run = () => { _staticOrderSettle = null; settleStaticOrder(); };
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
                if (_staticOrderSettle && typeof clearTimeout === 'function') clearTimeout(_staticOrderSettle);
                _staticOrderSettle = typeof setTimeout === 'function' ? setTimeout(run, 260) : null;
            }
            if (hintRelayout === 'staticFind') requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            if (hintRelayout === 'build') requestAnimationFrame(() => App.get('utilsGame')?.positionBuildHint?.());
            if (typeof hintRelayout === 'function') {
                requestAnimationFrame(() => hintRelayout({ App, state }));
            }
            requestAnimationFrame(clampTargetDisplay);
            requestAnimationFrame(() => App.get('spawn')?.reflowVisible?.());
        }

        function scheduleHintEffect(effect) {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            _hintTimer = setTimeout(() => {
                const root = hintRoot();
                if (root && root.classList) {
                    root.classList.add(effect === 'translucent' ? 'hint-translucent' : 'hint-hidden');
                }
                _hintTimer = null;
                relayout();
            }, hintEffectDelayMs());
        }

        /**
         * 显示题面，不删除提示 / 语音按钮。
         * 默认 1.5 秒后只让提示文字消失或变半透明；题面常显或本级 `off` 则保持常驻。
         */
        function showHint() {
            const td = targetDisplay();
            if (!td) return;
            const mode = state.get('currentMode');
            const persistent = !!presentation().persistentHint;
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            clearAllHintState();
            td.classList.remove('hint-hidden');

            // 声明常驻的题面（数学 / 拼词语等）不因级别或自动淡化隐藏。
            if (persistent) {
                relayout();
                return;
            }
            // 用户本局手动隐藏过：保持隐藏，只靠语音/重听按钮作答。
            if (_userDismissedForSession) {
                const root = hintRoot();
                if (root && root.classList) root.classList.add('hint-hidden');
                relayout();
                return;
            }
            if (shouldShowHintAlways()) {
                relayout();
                return;
            }
            if (isHintBlockedByLevel()) {
                const root = hintRoot();
                if (root && root.classList) root.classList.add('hint-hidden');
                relayout();
                return;
            }

            relayout();
            const effect = hintEffectForCurrentLevel();
            if (effect !== 'off') scheduleHintEffect(effect);
        }

        /** 答对组词等短暂反馈：取消本次自动淡化，但不覆盖孩子手动选择的隐藏状态。 */
        function revealForFeedback() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            if (!_userDismissedForSession) resetHintRoot(targetDisplay());
            relayout();
        }

        function hideHint() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            const persistent = !!presentation().persistentHint;
            if (persistent) {
                clearAllHintState();
                return;
            }
            clearAllHintState();
            const root = hintRoot();
            if (root && root.classList) root.classList.add('hint-hidden');
            const hintRelayout = layoutCapability().hintRelayout;
            if (hintRelayout === 'staticFind' || hintRelayout === 'order') {
                requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            } else if (hintRelayout === 'build') {
                requestAnimationFrame(() => App.get('utilsGame')?.positionBuildHint?.());
            } else if (typeof hintRelayout === 'function') {
                requestAnimationFrame(() => hintRelayout({ App, state }));
            }
        }

        /** 点击题面手动切换显隐：不与自动隐藏计时器打架。 */
        function toggleHint() {
            const td = targetDisplay();
            if (!td) return;
            const root = hintRoot();
            if (!root || !root.classList) return;
            // 常驻题面不提供手动隐藏。
            if (presentation().persistentHint) return;
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            const hidden = root.classList.contains('hint-hidden') || root.classList.contains('hint-translucent');
            if (hidden) {
                clearAllHintState();
                _userDismissedForSession = false;
                // 用户主动显示：保持可见，不重新安排自动隐藏
            } else {
                root.classList.add('hint-hidden');
                _userDismissedForSession = true;
            }
            relayout();
        }

        /** 清空挂起的隐藏定时器（开局/换题/退出/结算） */
        function clearHint() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            _userDismissedForSession = false;
        }

        function getHintEffectOverride(levelId) {
            const id = String(levelId || '');
            const value = readLevelOverrides()[id];
            return value === 'inherit' || validHintEffect(value) ? value : 'inherit';
        }

        function setHintEffectOverride(levelId, effect) {
            const id = String(levelId || '');
            if (!id) return;
            const map = readLevelOverrides();
            if (!effect || effect === 'inherit') delete map[id];
            else if (validHintEffect(effect)) map[id] = effect;
            else return;
            state.savePref('hintEffectByLevel', JSON.stringify(map));
        }

        exports.HINT_EFFECT_MODES = HINT_EFFECT_MODES.slice();
        exports.HINT_EFFECT_DEFAULT = HINT_EFFECT_DEFAULT;
        exports.HINT_EFFECT_DELAY_MS = HINT_EFFECT_DELAY_MS;
        exports.currentLevelNumber = currentLevelNumber;
        exports.currentLevelNumberForGame = currentLevelNumberForGame;
        exports.isHintBlockedByLevel = isHintBlockedByLevel;
        exports.shouldShowHintAlways = shouldShowHintAlways;
        exports.hintEffectForCurrentLevel = hintEffectForCurrentLevel;
        exports.getHintEffectOverride = getHintEffectOverride;
        exports.setHintEffectOverride = setHintEffectOverride;
        exports.relayout = relayout;
        exports.revealForFeedback = revealForFeedback;
        exports.showHint = showHint;
        exports.hideHint = hideHint;
        exports.toggleHint = toggleHint;
        exports.clearHint = clearHint;

        // 级数选择器只需要配置查询/更新，不反向持有 hints 模块。
        actions.register('getHintEffectModes', () => exports.HINT_EFFECT_MODES.slice());
        actions.register('getHintEffectOverride', getHintEffectOverride);
        actions.register('setHintEffectOverride', setHintEffectOverride);
    });
})();
