// ====== screen-probe.js — 屏幕可见性探测 ======
// 唯一负责回答「哪些飞行物此刻真的落在视口里」。
// modes（去重）与 spawn（生成去重）共用同一套判定，避免两处各写一遍
// 视口相交逻辑而出现行为漂移。
// 只依赖 flyingRegistry，不反向依赖 modes/spawn。

(function () {
    'use strict';

    App.register('screenProbe', function (exports, App) {
        const flying = App.get('flyingRegistry');

        /** 元素是否真的落在视口内（而不是仅仅存在于 DOM 里） */
        function isVisible(el) {
            if (!el || !el.isConnected) return false;
            if (el.classList.contains('already-clicked') || el.classList.contains('target-expired')
                || el.classList.contains('math-choice-expired')) return false;
            const label = el.querySelector('.flying-label');
            const r = (label || el).getBoundingClientRect();
            return r.width > 0 && r.height > 0
                && r.right > 0 && r.bottom > 0
                && r.left < window.innerWidth && r.top < window.innerHeight;
        }

        /**
         * 当前视口内可见的飞行元素。
         * 已飘出屏幕、只是还没到 animationend 被移除的旧泡泡不计入。
         */
        exports.visibleItems = function () {
            return (flying.list() || []).filter((el) => {
                if (!el || !el.isConnected) return false;
                if (el.classList.contains('already-clicked') || el.classList.contains('target-expired')
                || el.classList.contains('math-choice-expired')) return false;
                if (!el.dataset || !el.dataset.itemText) return false;
                return isVisible(el);
            });
        };

        /**
         * 视口内可见元素的文本集合。
         * @param {function} [normalize] 归一化函数（如繁简归一）；不传则返回原始文本
         */
        exports.visibleTexts = function (normalize) {
            const out = new Set();
            exports.visibleItems().forEach((el) => {
                const text = el.dataset.itemText;
                if (!text) return;
                out.add(normalize ? normalize(text) : text);
            });
            return out;
        };

        /** 视口内是否存在原始文本相同的元素 */
        exports.hasVisibleText = function (text) {
            return exports.visibleItems().some((el) => el.dataset.itemText === text);
        };
    });
})();
