// ====== hints.js — 题面提示（hint）显隐与定时的独立子系统 ======
// 从 game.js 搬出；game 仅保留 `showHint / hideHint / currentLevelNumber` 门面转发。
// 不依赖 game：静态重排 / 拼句定位在回调里惰性 App.get。

(function () {
    'use strict';

    App.register('hints', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');

        /** 提示在启动/播报后十秒内自动消失 */
        const HINT_DURATION_MS = 10000;

        let _hintTimer = null;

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

        /** 三级以后不显示左上角提示；随机级按高级处理。 */
        function isHintBlockedByLevel() {
            return currentLevelNumberForGame() >= 3;
        }

        /** 题面常显开关在三级以后不再强制显示。 */
        function shouldShowHintAlways() {
            return !!state.get('showHintAlways') && !isHintBlockedByLevel();
        }

        function relayout() {
            const mode = state.get('currentMode');
            if (mode === 'static-order') requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            if (mode === 'build') requestAnimationFrame(() => App.get('utilsGame')?.positionBuildHint?.());
        }

        /** 显示左上角提示词，自动隐藏；级数>2 直接保持隐藏；下次播报时再出来 */
        function showHint() {
            const td = utils.$('target-display');
            if (!td) return;
            const mode = state.get('currentMode');
            // 数学题面必须常驻：算式不是“听写提示”，隐藏后无法作答。
            // 拼句模式只有开启「题面常显」才显示顶部答案，默认仍由槽位面板/语音出题。
            if (mode === 'math') {
                td.classList.remove('hint-hidden');
                return;
            }
            if (isHintBlockedByLevel()) {
                td.classList.add('hint-hidden');
                relayout();
                return;
            }
            if (mode === 'static-order' || mode === 'build') {
                if (shouldShowHintAlways()) {
                    td.classList.remove('hint-hidden');
                    relayout();
                    return;
                }
            }
            const dur = isHintBlockedByLevel() ? 0 : HINT_DURATION_MS;
            if (dur <= 0) { td.classList.add('hint-hidden'); return; }
            td.classList.remove('hint-hidden');
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            _hintTimer = setTimeout(() => {
                const td2 = utils.$('target-display');
                if (td2) td2.classList.add('hint-hidden');
                _hintTimer = null;
            }, dur);
        }

        function hideHint() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            const td = utils.$('target-display');
            if (td) td.classList.add('hint-hidden');
            const mode = state.get('currentMode');
            if (mode === 'static-order') {
                requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            } else if (mode === 'build') {
                requestAnimationFrame(() => App.get('utilsGame')?.positionBuildHint?.());
            }
        }

        /** 清空挂起的隐藏定时器（开局/换题/退出/结算） */
        function clearHint() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
        }

        exports.currentLevelNumber = currentLevelNumber;
        exports.currentLevelNumberForGame = currentLevelNumberForGame;
        exports.isHintBlockedByLevel = isHintBlockedByLevel;
        exports.shouldShowHintAlways = shouldShowHintAlways;
        exports.showHint = showHint;
        exports.hideHint = hideHint;
        exports.clearHint = clearHint;
    });
})();
