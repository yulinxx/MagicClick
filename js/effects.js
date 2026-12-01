// ====== effects.js — 视觉特效（命中/失败随机粒子、爆炸、震动、庆祝）======
(function () {
    'use strict';

    App.register('effects', function (exports, App) {
        const utils = App.get('utils');

        /** 取飞行物的可见矩形（拆字/反义词模式容器 0 尺寸，需用下方标签） */
        function visibleRect(element) {
            let r = element.getBoundingClientRect();
            if (!r.width || !r.height) {
                const lb = element.querySelector && element.querySelector('.flying-label');
                if (lb) r = lb.getBoundingClientRect();
            }
            return r;
        }

        /** 通用粒子迸发：从元素中心向四周飞散 */
        function burstAt(element, style) {
            const r = visibleRect(element);
            const pr = utils.$('flying-items').getBoundingClientRect();
            const cx = r.left - pr.left + r.width / 2;
            const cy = r.top - pr.top + r.height / 2;
            const layer = utils.$('effects-layer');
            if (!layer) return;
            for (let i = 0; i < style.count; i++) {
                setTimeout(() => {
                    const c = document.createElement('div');
                    c.textContent = style.emojis[i % style.emojis.length];
                    const angle = (Math.PI * 2 * i) / style.count + Math.random() * 0.6;
                    const dist = style.spread * (0.55 + Math.random() * 0.7);
                    c.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;`
                        + `font-size:${style.size}rem;z-index:130;pointer-events:none;`
                        + `--tx:${Math.round(Math.cos(angle) * dist)}px;--ty:${Math.round(Math.sin(angle) * dist)}px;`
                        + `animation:burstOut 0.75s cubic-bezier(0.2,0.8,0.3,1) forwards;`;
                    layer.appendChild(c);
                    setTimeout(() => c.remove(), 820);
                }, i * 30);
            }
        }

        /** 🎯 命中成功 — 每次随机选一种庆祝效果 */
        const HIT_STYLES = [
            { emojis: ['🪙'], count: 7, size: 2.0, spread: 95 },              // 金币爆裂
            { emojis: ['⭐', '🌟', '✨'], count: 10, size: 2.2, spread: 115 },  // 星星四溅
            { emojis: ['💖', '💕', '❤️'], count: 9, size: 2.2, spread: 105 },  // 爱心纷飞
            { emojis: ['🎊', '🎉', '🎈'], count: 10, size: 2.3, spread: 125 }, // 礼花彩带
            { emojis: ['🫧', '💫', '🌈'], count: 9, size: 2.2, spread: 110 },  // 泡泡彩虹
            { emojis: ['🍬', '🍭', '🧁'], count: 8, size: 2.2, spread: 100 }   // 糖果甜点
        ];
        exports.celebrateHit = function (element) {
            burstAt(element, HIT_STYLES[Math.floor(Math.random() * HIT_STYLES.length)]);
        };

        /** 💥 命中错误 — 每次随机选一种失败效果 */
        const FAIL_STYLES = [
            { emojis: ['💥'], count: 1, size: 3.6, spread: 12 },              // 大爆炸
            { emojis: ['😵', '💫'], count: 5, size: 2.4, spread: 75 },         // 眩晕
            { emojis: ['💨', '🌫️'], count: 6, size: 2.3, spread: 85 },         // 烟雾
            { emojis: ['⚡', '❌'], count: 5, size: 2.4, spread: 80 },          // 闪电叉号
            { emojis: ['😢', '💧'], count: 5, size: 2.3, spread: 70 }          // 眼泪
        ];
        exports.showFail = function (element) {
            burstAt(element, FAIL_STYLES[Math.floor(Math.random() * FAIL_STYLES.length)]);
            exports.shakeScreen();
        };

        /** 爆炸特效（保留旧 API，供其它模块调用） */
        exports.createExplosion = function (element) {
            burstAt(element, { emojis: ['💥'], count: 1, size: 3.6, spread: 12 });
        };

        /** 金币爆炸特效（保留旧 API） */
        exports.createCoinBurst = function (element) {
            burstAt(element, { emojis: ['🪙'], count: 7, size: 2.0, spread: 95 });
        };

        /** 屏幕震动 */
        exports.shakeScreen = function () {
            const gs = utils.$('game-screen');
            gs.classList.add('shake');
            setTimeout(() => gs.classList.remove('shake'), 350);
        };

        /** 短语完成时的烟花庆祝 */
        exports.celebratePhraseCompletion = function () {
            App.get('audio').playSound('success');
            for (let i = 0; i < 12; i++) {
                setTimeout(() => {
                    const x = 20 + Math.random() * 60;
                    const y = 20 + Math.random() * 50;
                    const c = document.createElement('div');
                    c.className = 'fx-temp';
                    c.textContent = ['⭐', '🎉', '🎊', '✨', '🌟', '🎈'][Math.floor(Math.random() * 6)];
                    c.style.cssText = `position:absolute;left:${x}%;top:${y}%;font-size:2.5rem;z-index:120;pointer-events:none;animation:bounceIn 0.5s ease-out;`;
                    utils.$('game-screen').appendChild(c);
                    setTimeout(() => c.remove(), 1500);
                }, i * 80);
            }
        };

        // 兼容旧全局调用
        window.createExplosion = exports.createExplosion;
        window.createCoinBurst = exports.createCoinBurst;
        window.shakeScreen = exports.shakeScreen;

    });
})();
