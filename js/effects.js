// ====== effects.js — 视觉特效（命中/失败随机粒子、爆炸、震动、庆祝）======
(function () {
    'use strict';

    App.register('effects', function (exports, App) {
        const utils = App.get('utils');

        /** 随机选一种反馈；每次触发都重新掷随机数。 */
        function pickRandom(list) {
            return list[Math.floor(Math.random() * list.length)];
        }

        /** 答对浮动鼓励语：低龄儿童易懂、语气活泼 */
        const GREAT_PHRASES = [
            '太棒啦！', '好厉害！', '答对咯！', '真聪明！', '继续加油！',
            '真厉害！', '好棒呀！', '太厉害了！', '答对啦！', '你真棒！',
            '好样的！', '完美！', '了不起！', '真不错！', '赞！',
            'Good Job!', 'Great!', 'Awesome!', 'Excellent!', 'Well Done!',
            'Amazing!', 'Fantastic!', 'Super!', 'Bravo!', 'Cool!',
            'Nice!', 'Wonderful!', 'Perfect!', 'You Rock!', 'Hooray!'
        ];

        /** 过程与努力夸奖：侧重肯定专注、进步与方法，潜移默化培养成长型思维 */
        const EFFORT_PHRASES = [
            '你很专注哦！', '进步很大！', '坚持就是胜利！', '你的思路很清晰！',
            '你找到了好方法！', '越来越熟练了！', '认真的样子真帅！', '努力就有收获！',
            '你思考得很深入！', '比上次更棒了！',
            'Focus!', 'Progress!', 'Keep trying!', 'Smart thinking!',
            'Nice work!', 'You are improving!', 'Great effort!', 'Well done!'
        ];

        /** 答对夸奖抽取：基础夸奖与过程/努力夸奖各占一半，平衡即时情绪反馈与成长引导 */
        function pickGreatPhrase() {
            const pool = Math.random() < 0.5 ? GREAT_PHRASES : EFFORT_PHRASES;
            return pickRandom(pool);
        }

        /** 答错温柔鼓励语：不说"错"，只给正向引导 */
        const ENCOURAGE_PHRASES = [
            '再试试看～', '差一点点！', '没关系', '再来一次吧', '加油！',
            '别灰心～', '再试一次吧', '你可以的！', '慢慢来～', '没关系的',
            '快对啦！', '再想想～', '不着急哦', '下次一定行', '加油哦～',
            'Try Again', 'Keep Going', 'Almost!', 'Nice Try', "Don't Give Up",
            'You Can Do It', 'Take Your Time', 'So Close', 'One More Time',
            'Keep It Up', 'Never Mind', 'Almost There', 'You Got This',
            // 温和引导：把失误视为学习机会，避免负面感受
            '我们一起找找答案～', '深呼吸，再想想', '离成功不远啦！',
            '换个思路试试？', '错误也是学习的机会哦',
            'Let us figure it out', 'Learning from mistakes', 'One step closer'
        ];

        /** 浮动提示出现概率：避免每次点击都弹，仅 20% 的命中/失误时显示 */
        const FLOAT_SHOW_PROBABILITY = 0.2;
        function shouldShowFloat() { return Math.random() < FLOAT_SHOW_PROBABILITY; }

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
            burstAt(element, pickRandom(HIT_STYLES));
            // 🎉 童趣物理层：答对时在命中位置飘出随机鼓励语
            exports.greatFloat(element);
        };

        /** 💥 命中错误 — 每次随机选一种失败效果 */
        const FAIL_STYLES = [
            { emojis: ['💥'], count: 1, size: 3.6, spread: 12 },              // 大爆炸
            { emojis: ['😵', '💫'], count: 5, size: 2.4, spread: 75 },         // 眩晕
            { emojis: ['💨', '🌫️'], count: 6, size: 2.3, spread: 85 },         // 烟雾
            { emojis: ['⚡', '❌'], count: 5, size: 2.4, spread: 80 },          // 闪电叉号
            { emojis: ['😢', '💧'], count: 5, size: 2.3, spread: 70 }          // 眼泪
        ];
        // 同一个泡泡连续点错时，取消上一段动画并重新抖动
        const wrongShakeAnims = new WeakMap();
        const WRONG_SHAKE_DURATION = 280;
        const WRONG_SHAKE_DISTANCE = 6;

        function prefersReducedMotion() {
            return !!(window.matchMedia
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        }

        /** 普通动态泡泡只抖动自身，避免整屏晃动；战斗机仍保留坠落反馈。 */
        function shakeFlyingBubble(element) {
            if (prefersReducedMotion()) return;
            const previous = wrongShakeAnims.get(element);
            if (previous) {
                try { previous.cancel(); } catch (_e) { /* ignore */ }
            }
            if (typeof element.animate !== 'function') {
                exports.shakeScreen();
                return;
            }

            try {
                const distance = WRONG_SHAKE_DISTANCE;
                const animation = element.animate([
                    { translate: '0px 0px', offset: 0 },
                    { translate: `-${distance}px 0px`, offset: 0.2 },
                    { translate: `${distance}px 0px`, offset: 0.4 },
                    { translate: `-${Math.round(distance * 0.65)}px 0px`, offset: 0.6 },
                    { translate: `${Math.round(distance * 0.65)}px 0px`, offset: 0.8 },
                    { translate: '0px 0px', offset: 1 }
                ], {
                    duration: WRONG_SHAKE_DURATION,
                    easing: 'ease-in-out'
                });
                wrongShakeAnims.set(element, animation);
                const clear = () => {
                    if (wrongShakeAnims.get(element) === animation) wrongShakeAnims.delete(element);
                };
                animation.onfinish = clear;
                animation.oncancel = clear;
            } catch (_e) {
                // 动画 API 异常不能中断计分、音效和重读题目的主流程
                exports.shakeScreen();
            }
        }

        exports.showFail = function (element) {
            burstAt(element, pickRandom(FAIL_STYLES));
            const state = App.get('state');
            const isFlyingBubble = !!(element && element.classList
                && element.classList.contains('flying-item'));
            if (isFlyingBubble && !state?.get('fighterMode')) {
                shakeFlyingBubble(element);
            } else {
                exports.shakeScreen();
            }
            // 🎉 童趣物理层：答错时在位置飘出温柔鼓励语（不说"错啦"，说"再试试"）
            exports.encourageFloat(element);
        };

        // ================================================================
        //  点击空白：少量、短促的小烟花；不拦截点击，不覆盖内容
        // ================================================================

        /** 从任意视口坐标放出一小把粒子。 */
        function burstAtPoint(clientX, clientY, style) {
            if (!document.body) return;
            const x = Number.isFinite(clientX) ? clientX : window.innerWidth / 2;
            const y = Number.isFinite(clientY) ? clientY : window.innerHeight / 2;
            const count = Math.max(1, Number(style.count) || 4);

            for (let i = 0; i < count; i++) {
                setTimeout(() => {
                    if (!document.body) return;
                    const c = document.createElement('div');
                    c.className = 'mc-blank-spark';
                    c.textContent = style.emojis[i % style.emojis.length];
                    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.55;
                    const dist = style.spread * (0.5 + Math.random() * 0.55);
                    c.style.cssText = `position:fixed;left:${x}px;top:${y}px;`
                        + `font-size:${style.size}rem;z-index:1000;pointer-events:none;`
                        + `--tx:${Math.round(Math.cos(angle) * dist)}px;--ty:${Math.round(Math.sin(angle) * dist)}px;`
                        + `animation:burstOut 0.7s cubic-bezier(0.2,0.8,0.3,1) forwards;`;
                    document.body.appendChild(c);
                    setTimeout(() => c.remove(), 760);
                }, i * 22);
            }
        }

        /** 每次随机一种“轻烟花”；数量比答题反馈更少。 */
        const BLANK_SPARK_STYLES = [
            { emojis: ['✨', '⭐', '🌟'], count: 4, size: 1.05, spread: 36 }, // 星光
            { emojis: ['🎊', '🎉', '🎈'], count: 5, size: 1.1, spread: 42 },  // 派对
            { emojis: ['💖', '💕', '💫'], count: 4, size: 1.0, spread: 34 },  // 爱心
            { emojis: ['🫧', '🌈', '🎈'], count: 4, size: 1.05, spread: 38 }, // 泡泡
            { emojis: ['🍬', '🍭', '🧁'], count: 4, size: 1.0, spread: 34 },  // 糖果
            { emojis: ['🎆', '🎇', '✨'], count: 5, size: 1.05, spread: 42 }  // 小烟花
        ];

        exports.showBlankFireworks = function (clientX, clientY) {
            burstAtPoint(clientX, clientY, pickRandom(BLANK_SPARK_STYLES));
        };

        /** 不在按钮、输入框、答题卡片、槽位等可交互区域触发“空白点击”。 */
        const NON_BLANK_CLICK_SELECTOR = [
            'a', 'button', 'input', 'select', 'textarea', 'label', 'summary',
            '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]',
            '[role="switch"]', '[role="menuitem"]', '[role="tab"]',
            '[contenteditable]:not([contenteditable="false"])',
            '[tabindex]:not([tabindex="-1"])',
            '.flying-item', '.static-bubble', '.static-token', '.static-slot',
            '.phrase-slot', '.topic-card', '.mc-blank-spark'
        ].join(',');

        function onBlankClick(e) {
            // correct / wrong 已有独立随机反馈；spawn 的容错命中会标记此事件。
            if (e._mcSkipBlankSparks) return;
            if (e.button != null && e.button !== 0) return;

            const target = e.target;
            if (target && typeof target.closest === 'function'
                && target.closest(NON_BLANK_CLICK_SELECTOR)) return;

            const x = Number.isFinite(e.clientX) ? e.clientX : window.innerWidth / 2;
            const y = Number.isFinite(e.clientY) ? e.clientY : window.innerHeight / 2;
            exports.showBlankFireworks(x, y);
        }

        document.addEventListener('click', onBlankClick);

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

        // ================================================================
        //  🎉 童趣物理层钩子：连击里程碑闪光、浮动文字、金币/分数弹跳
        //  所有 CSS 动画定义在 style-kids.css
        // ================================================================

        /** 连击里程碑闪光层 — 全屏柔和闪光（JS 创建 + 自动清理） */
        exports.comboFlash = function (kind) {
            const gs = utils.$('game-screen');
            if (!gs) return;
            const layer = document.createElement('div');
            layer.className = `combo-flash combo-flash-${kind}`;
            layer.style.cssText = 'position:absolute;inset:0;z-index:999;pointer-events:none;border-radius:inherit;';
            gs.appendChild(layer);
            setTimeout(() => layer.remove(), 800);
        };

        /** 连击里程碑文字弹层 — 屏幕中央弹出 "超神连击！" 之类的大字
         *  位置特意设在屏幕偏上（top: 35%），避开飞行物密集带（通常 50%-85%）。 */
        exports.milestoneText = function (text, kind) {
            const el = document.createElement('div');
            el.className = 'combo-milestone-text';
            el.textContent = text;
            // 按里程碑档位给不同颜色
            const colors = {
                5:   'linear-gradient(135deg,#FFD700,#FF8A00)',
                10:  'linear-gradient(135deg,#FF69B4,#FF1493)',
                super: 'linear-gradient(135deg,#60A5FA,#C084FC,#F472B6)'
            };
            el.style.background = colors[kind] || colors[5];
            el.style.webkitBackgroundClip = 'text';
            el.style.backgroundClip = 'text';
            el.style.color = 'transparent';
            el.style.top = '35%';   // 避开飞行物密集带
            document.body.appendChild(el);
            setTimeout(() => el.remove(), 1500);
        };

        /** 命中时 "太棒啦" 浮动文字 — 从元素头顶冒出，不遮挡 hit-popping 放大效果 */
        exports.greatFloat = function (element) {
            if (!element || !document || !document.body) return;
            // 仅 20% 的命中弹出鼓励语，避免每次点击都提示造成干扰
            if (!shouldShowFloat()) return;
            let cx = 0, cy = 0;
            try {
                const r = visibleRect(element);
                cx = r.width ? r.left + r.width / 2 : 0;
                // 从飞行物 **顶部往上 30px** 开始冒，避开 hit-popping 的放大光晕
                // （浮动文字中心将对齐此点，再加动画向上飘，完全不遮挡）
                cy = r.height ? r.top - 30 : 0;
            } catch (_e) { return; }
            const pr = utils.$('flying-items')?.getBoundingClientRect?.();
            if (pr) { cx -= pr.left; cy -= pr.top; }
            const container = pr ? utils.$('flying-items') : (utils.$('stage') || document.body);
            if (!container || typeof container.appendChild !== 'function') return;
            const el = document.createElement('div');
            el.className = 'great-float';
            el.textContent = pickGreatPhrase();
            el.style.left = cx + 'px';
            el.style.top = cy + 'px';
            container.appendChild(el);
            setTimeout(() => el.remove(), 1300);
        };

        /** 答错时温柔鼓励语 — 从元素头顶冒出，不遮挡 hit-popping 放大效果 */
        exports.encourageFloat = function (element) {
            if (!element || !document || !document.body) return;
            // 仅 20% 的失误弹出鼓励语，避免每次点击都提示造成干扰
            if (!shouldShowFloat()) return;
            let cx = 0, cy = 0;
            try {
                const r = visibleRect(element);
                cx = r.width ? r.left + r.width / 2 : 0;
                // 同 greatFloat：从飞行物顶部往上 10px 开始
                cy = r.height ? r.top - 10 : 0;
            } catch (_e) { return; }
            const pr = utils.$('flying-items')?.getBoundingClientRect?.();
            if (pr) { cx -= pr.left; cy -= pr.top; }
            const container = pr ? utils.$('flying-items') : (utils.$('stage') || document.body);
            if (!container || typeof container.appendChild !== 'function') return;
            const el = document.createElement('div');
            el.className = 'encourage-float';
            el.textContent = pickRandom(ENCOURAGE_PHRASES);
            el.style.left = cx + 'px';
            el.style.top = cy + 'px';
            container.appendChild(el);
            setTimeout(() => el.remove(), 1500);
        };

        /** 金币胶囊弹跳动画 — 给 .coin-icon 加临时 class */
        exports.bounceCoin = function () {
            document.querySelectorAll('.coin-display .coin-icon').forEach(icon => {
                icon.classList.remove('coin-just-earned');
                // 强制 reflow 让同一事件多次触发也能重放
                void icon.offsetWidth;
                icon.classList.add('coin-just-earned');
                setTimeout(() => icon.classList.remove('coin-just-earned'), 550);
            });
        };

        /** 分数胶囊跳动动画 */
        exports.popScore = function () {
            document.querySelectorAll('.score-display').forEach(el => {
                el.classList.remove('score-just-changed');
                void el.offsetWidth;
                el.classList.add('score-just-changed');
                setTimeout(() => el.classList.remove('score-just-changed'), 450);
            });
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
