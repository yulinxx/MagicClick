// ====== hints.js — 题面提示（hint）显隐与定时的独立子系统 ======
// 从 game.js 搬出；game 仅保留 `showHint / hideHint / currentLevelNumber` 门面转发。
// 不依赖 game：静态重排 / 拼句定位在回调里惰性 App.get。

(function () {
    'use strict';

    App.register('hints', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');

        /** 默认提示在播报后十秒内自动消失；题面常显开启时保持常驻。 */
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
            const mode = state.get('currentMode');
            if (mode === 'static-order') requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            if (mode === 'static-find') requestAnimationFrame(() => App.get('staticLayout')?.relayout?.());
            if (mode === 'build') requestAnimationFrame(() => App.get('utilsGame')?.positionBuildHint?.());
            requestAnimationFrame(clampTargetDisplay);
            requestAnimationFrame(() => App.get('spawn')?.reflowVisible?.());
        }

        /** 显示题面；默认十秒自动隐藏，高等级默认隐藏，题面常显则所有级数常驻。 */
        function showHint() {
            const td = utils.$('target-display');
            if (!td) return;
            const mode = state.get('currentMode');
            // 数学题面必须常驻：算式不是“听写提示”，隐藏后无法作答。
            // 拼句模式只有开启「题面常显」才显示顶部答案，默认仍由槽位面板/语音出题。
            if (mode === 'math') {
                td.classList.remove('hint-hidden');
                relayout();
                return;
            }
            // 拼词语：题面提示（含已答正确的中文意思）不隐藏、不因级数收回；一直显示。
            if (mode === 'pair-word') {
                if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
                td.classList.remove('hint-hidden');
                relayout();
                return;
            }
            if (shouldShowHintAlways()) {
                if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
                td.classList.remove('hint-hidden');
                relayout();
                return;
            }
            if (isHintBlockedByLevel()) {
                td.classList.add('hint-hidden');
                relayout();
                return;
            }
            td.classList.remove('hint-hidden');
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            relayout();
            _hintTimer = setTimeout(() => {
                const td2 = utils.$('target-display');
                if (td2) td2.classList.add('hint-hidden');
                _hintTimer = null;
                relayout();
            }, HINT_DURATION_MS);
        }

        function hideHint() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            const td = utils.$('target-display');
            const mode = state.get('currentMode');
            if (mode === 'math') {
                if (td) td.classList.remove('hint-hidden');
                return;
            }
            if (mode === 'pair-word') {
                if (td) td.classList.remove('hint-hidden');
                return;
            }
            if (td) td.classList.add('hint-hidden');
            if (mode === 'static-order' || mode === 'static-find') {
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
        exports.relayout = relayout;
        exports.showHint = showHint;
        exports.hideHint = hideHint;
        exports.clearHint = clearHint;
    });
})();
