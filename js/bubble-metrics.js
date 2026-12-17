// @ts-check
// ====== bubble-metrics.js — 泡泡尺寸/文字倍率共用的度量 ======
// 动态飞行（spawn.js）与静态布局（static-layout.js）从这里取同一份档位表、
// 触控下限和 CSS 倍率读取逻辑，避免布局模块反向依赖生成引擎。

(function () {
    'use strict';

    App.register('bubbleMetrics', /** @param {any} exports */ function (exports) {
        // 泡泡文字统一倍率：优先 x2，空间不足时按固定档位降档
        const TEXT_TIERS = [2, 1.8, 1.6, 1.4];
        const MIN_TOUCH_TARGET = 44;

        /**
         * 读取目标元素上生效的 --bubble-text-scale；默认读 :root，回落到 :root 再退化为 1
         * @param {Element} [el]
         */
        function textScale(el) {
            const target = el || document.documentElement;
            const raw = parseFloat(getComputedStyle(target).getPropertyValue('--bubble-text-scale'));
            if (isFinite(raw) && raw > 0) return raw;
            if (target !== document.documentElement) {
                const rootRaw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bubble-text-scale'));
                if (isFinite(rootRaw) && rootRaw > 0) return rootRaw;
            }
            return 1;
        }

        /** 动态模式按视口选档：横屏矮视口最容易压字，优先降档；其余保持 x2 */
        function dynamicTier() {
            const w = window.innerWidth;
            const h = window.innerHeight;
            if (h <= 430) return 1.4;
            if (w <= 350) return 1.6;
            return 2;
        }

        exports.TEXT_TIERS = TEXT_TIERS;
        exports.MIN_TOUCH_TARGET = MIN_TOUCH_TARGET;
        exports.textScale = textScale;
        exports.dynamicTier = dynamicTier;
    });
})();
