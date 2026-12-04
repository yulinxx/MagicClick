// ====== visuals.js — 飞行物载体渲染入口（泡泡壳 + 本地 Twemoji 素材）======
// 设计约束：
//   1. 返回值只是 .flying-item / .static-bubble 内部的普通子元素，不绝对定位、不脱离容器，
//      保证 getBoundingClientRect 仍是命中判定与临近减速的唯一依据。
//   2. 尺寸由 CSS 以 1em 表达，跟随容器的字号（即 --emoji-scale / --bubble-size），
//      不参与飞行动画；动画继续挂在 .flying-item 容器上。
//   3. 素材缺失或加载失败时回退为 emoji 字符，不出现空白或破图。
//
// 素材来源：Twemoji 15.0.0（npm @twemoji/svg），图形 CC BY 4.0。
// 署名与完整许可见 assets/twemoji/LICENSE。
(function () {
    'use strict';

    var TWEMOJI_BASE = 'assets/twemoji/';

    // emoji 字符 → 本地 Twemoji 文件名（仅收录 data.js 与皮肤当前实际用到的字符）
    var TWEMOJI_MAP = {
        "1️⃣": "31-20e3.svg",
        "2️⃣": "32-20e3.svg",
        "3️⃣": "33-20e3.svg",
        "↔️": "2194.svg",
        "⏹️": "23f9.svg",
        "☀️": "2600.svg",
        "☂️": "2602.svg",
        "☕": "2615.svg",
        "⚔️": "2694.svg",
        "⚖️": "2696.svg",
        "⚡": "26a1.svg",
        "⚪": "26aa.svg",
        "⚫": "26ab.svg",
        "⚽": "26bd.svg",
        "⛄": "26c4.svg",
        "⛰️": "26f0.svg",
        "⛵": "26f5.svg",
        "✅": "2705.svg",
        "✈️": "2708.svg",
        "✋": "270b.svg",
        "✍️": "270d.svg",
        "✏️": "270f.svg",
        "✨": "2728.svg",
        "❄️": "2744.svg",
        "❤️": "2764.svg",
        "➡️": "27a1.svg",
        "⬅️": "2b05.svg",
        "⬆️": "2b06.svg",
        "⬇️": "2b07.svg",
        "⭐": "2b50.svg",
        "🌅": "1f305.svg",
        "🌆": "1f306.svg",
        "🌈": "1f308.svg",
        "🌊": "1f30a.svg",
        "🌍": "1f30d.svg",
        "🌕": "1f315.svg",
        "🌙": "1f319.svg",
        "🌞": "1f31e.svg",
        "🌟": "1f31f.svg",
        "🌤️": "1f324.svg",
        "🌧️": "1f327.svg",
        "🌬️": "1f32c.svg",
        "🌱": "1f331.svg",
        "🌲": "1f332.svg",
        "🌵": "1f335.svg",
        "🌸": "1f338.svg",
        "🌿": "1f33f.svg",
        "🍂": "1f342.svg",
        "🍃": "1f343.svg",
        "🍇": "1f347.svg",
        "🍉": "1f349.svg",
        "🍊": "1f34a.svg",
        "🍋": "1f34b.svg",
        "🍌": "1f34c.svg",
        "🍎": "1f34e.svg",
        "🍐": "1f350.svg",
        "🍑": "1f351.svg",
        "🍔": "1f354.svg",
        "🍕": "1f355.svg",
        "🍚": "1f35a.svg",
        "🍜": "1f35c.svg",
        "🍞": "1f35e.svg",
        "🍦": "1f366.svg",
        "🍩": "1f369.svg",
        "🍪": "1f36a.svg",
        "🍬": "1f36c.svg",
        "🍭": "1f36d.svg",
        "🍰": "1f370.svg",
        "🍲": "1f372.svg",
        "🍴": "1f374.svg",
        "🍵": "1f375.svg",
        "🍷": "1f377.svg",
        "🍽️": "1f37d.svg",
        "🎀": "1f380.svg",
        "🎁": "1f381.svg",
        "🎊": "1f38a.svg",
        "🎎": "1f38e.svg",
        "🎒": "1f392.svg",
        "🎢": "1f3a2.svg",
        "🎤": "1f3a4.svg",
        "🎨": "1f3a8.svg",
        "🎮": "1f3ae.svg",
        "🎯": "1f3af.svg",
        "🎵": "1f3b5.svg",
        "🎻": "1f3bb.svg",
        "🏃": "1f3c3.svg",
        "🏊": "1f3ca.svg",
        "🏚️": "1f3da.svg",
        "🏠": "1f3e0.svg",
        "🏫": "1f3eb.svg",
        "🐀": "1f400.svg",
        "🐂": "1f402.svg",
        "🐄": "1f404.svg",
        "🐉": "1f409.svg",
        "🐋": "1f40b.svg",
        "🐍": "1f40d.svg",
        "🐎": "1f40e.svg",
        "🐐": "1f410.svg",
        "🐑": "1f411.svg",
        "🐒": "1f412.svg",
        "🐔": "1f414.svg",
        "🐘": "1f418.svg",
        "🐜": "1f41c.svg",
        "🐟": "1f41f.svg",
        "🐢": "1f422.svg",
        "🐣": "1f423.svg",
        "🐦": "1f426.svg",
        "🐦‍⬛": "1f426-200d-2b1b.svg",
        "🐧": "1f427.svg",
        "🐨": "1f428.svg",
        "🐫": "1f42b.svg",
        "🐬": "1f42c.svg",
        "🐭": "1f42d.svg",
        "🐮": "1f42e.svg",
        "🐯": "1f42f.svg",
        "🐰": "1f430.svg",
        "🐱": "1f431.svg",
        "🐲": "1f432.svg",
        "🐴": "1f434.svg",
        "🐵": "1f435.svg",
        "🐶": "1f436.svg",
        "🐷": "1f437.svg",
        "🐸": "1f438.svg",
        "🐺": "1f43a.svg",
        "🐻": "1f43b.svg",
        "🐻‍❄️": "1f43b-200d-2744-fe0f.svg",
        "🐼": "1f43c.svg",
        "🐾": "1f43e.svg",
        "🐿️": "1f43f.svg",
        "👀": "1f440.svg",
        "👁️": "1f441.svg",
        "👂": "1f442.svg",
        "👃": "1f443.svg",
        "👄": "1f444.svg",
        "👈": "1f448.svg",
        "👉": "1f449.svg",
        "👋": "1f44b.svg",
        "👍": "1f44d.svg",
        "👎": "1f44e.svg",
        "👑": "1f451.svg",
        "👕": "1f455.svg",
        "👤": "1f464.svg",
        "👦": "1f466.svg",
        "👧": "1f467.svg",
        "👨": "1f468.svg",
        "👨‍⚕️": "1f468-200d-2695-fe0f.svg",
        "👨‍🌾": "1f468-200d-1f33e.svg",
        "👨‍👦": "1f468-200d-1f466.svg",
        "👨‍🚒": "1f468-200d-1f692.svg",
        "👩": "1f469.svg",
        "👩‍🏫": "1f469-200d-1f3eb.svg",
        "👩‍👧": "1f469-200d-1f467.svg",
        "👮": "1f46e.svg",
        "👴": "1f474.svg",
        "👵": "1f475.svg",
        "👶": "1f476.svg",
        "👼": "1f47c.svg",
        "👾": "1f47e.svg",
        "💃": "1f483.svg",
        "💔": "1f494.svg",
        "💖": "1f496.svg",
        "💡": "1f4a1.svg",
        "💧": "1f4a7.svg",
        "💨": "1f4a8.svg",
        "💪": "1f4aa.svg",
        "💫": "1f4ab.svg",
        "💬": "1f4ac.svg",
        "💭": "1f4ad.svg",
        "💰": "1f4b0.svg",
        "📈": "1f4c8.svg",
        "📏": "1f4cf.svg",
        "📐": "1f4d0.svg",
        "📖": "1f4d6.svg",
        "📚": "1f4da.svg",
        "📜": "1f4dc.svg",
        "📻": "1f4fb.svg",
        "🔍": "1f50d.svg",
        "🔒": "1f512.svg",
        "🔓": "1f513.svg",
        "🔔": "1f514.svg",
        "🔢": "1f522.svg",
        "🔥": "1f525.svg",
        "🔴": "1f534.svg",
        "🔵": "1f535.svg",
        "🖊️": "1f58a.svg",
        "😄": "1f604.svg",
        "😍": "1f60d.svg",
        "😢": "1f622.svg",
        "😮": "1f62e.svg",
        "😯": "1f62f.svg",
        "😱": "1f631.svg",
        "😴": "1f634.svg",
        "🙋": "1f64b.svg",
        "🙏": "1f64f.svg",
        "🚀": "1f680.svg",
        "🚁": "1f681.svg",
        "🚂": "1f682.svg",
        "🚗": "1f697.svg",
        "🚢": "1f6a2.svg",
        "🚪": "1f6aa.svg",
        "🚶": "1f6b6.svg",
        "🛍️": "1f6cd.svg",
        "🛠️": "1f6e0.svg",
        "🛡️": "1f6e1.svg",
        "🛣️": "1f6e3.svg",
        "🛩️": "1f6e9.svg",
        "🛫": "1f6eb.svg",
        "🛳️": "1f6f3.svg",
        "🛸": "1f6f8.svg",
        "🟡": "1f7e1.svg",
        "🟢": "1f7e2.svg",
        "🟫": "1f7eb.svg",
        "🤔": "1f914.svg",
        "🤗": "1f917.svg",
        "🤝": "1f91d.svg",
        "🤫": "1f92b.svg",
        "🤲": "1f932.svg",
        "🤸": "1f938.svg",
        "🥕": "1f955.svg",
        "🥚": "1f95a.svg",
        "🥛": "1f95b.svg",
        "🥤": "1f964.svg",
        "🥪": "1f96a.svg",
        "🥶": "1f976.svg",
        "🦁": "1f981.svg",
        "🦂": "1f982.svg",
        "🦅": "1f985.svg",
        "🦆": "1f986.svg",
        "🦈": "1f988.svg",
        "🦉": "1f989.svg",
        "🦊": "1f98a.svg",
        "🦌": "1f98c.svg",
        "🦎": "1f98e.svg",
        "🦒": "1f992.svg",
        "🦓": "1f993.svg",
        "🦢": "1f9a2.svg",
        "🦶": "1f9b6.svg",
        "🦸": "1f9b8.svg",
        "🧀": "1f9c0.svg",
        "🧁": "1f9c1.svg",
        "🧃": "1f9c3.svg",
        "🧈": "1f9c8.svg",
        "🧑‍🎓": "1f9d1-200d-1f393.svg",
        "🧒": "1f9d2.svg",
        "🧗": "1f9d7.svg",
        "🧸": "1f9f8.svg",
        "🧼": "1f9fc.svg",
        "🪁": "1fa81.svg",
        "🪐": "1fa90.svg",
        "🪑": "1fa91.svg",
        "🪜": "1fa9c.svg",
        "🪨": "1faa8.svg",
    };

    // 去掉变体选择符后再查一次，兼容未来数据里出现不带 FE0F 的等价写法
    var TWEMOJI_MAP_PLAIN = {};
    Object.keys(TWEMOJI_MAP).forEach(function (key) {
        var plain = key.replace(/\uFE0F/g, '');
        if (!TWEMOJI_MAP_PLAIN[plain]) TWEMOJI_MAP_PLAIN[plain] = TWEMOJI_MAP[key];
    });

    function resolveAsset(emoji) {
        if (!emoji) return '';
        var key = String(emoji);
        return TWEMOJI_MAP[key] || TWEMOJI_MAP_PLAIN[key.replace(/\uFE0F/g, '')] || '';
    }

    // 数据里没有配图的词条（部分汉字/词语的 emoji 是空字符串）用这组图标兜底。
    // 优先使用调用方传入的皮肤图标池（skin.flying），没有时退回学习主题图标。
    var DEFAULT_CARRIER_EMOJIS = ['📖', '✏️', '💡', '🌟', '📚'];
    var _fallbackEmojiIdx = 0;

    function pickFallbackEmoji(pool) {
        var list = [];
        if (Array.isArray(pool)) {
            for (var i = 0; i < pool.length; i++) {
                if (pool[i]) list.push(pool[i]);
            }
        }
        if (!list.length) list = DEFAULT_CARRIER_EMOJIS;
        // 轮转而不是纯随机：同一批泡泡默认图标分布均匀，也不会连续重复
        var picked = list[_fallbackEmojiIdx % list.length];
        _fallbackEmojiIdx++;
        return picked;
    }

    App.register('visuals', function (exports) {
        /** 渐变 id 计数器 — 同屏多个载体必须使用不同 id */
        let _uid = 0;

        /** 最小转义 — 内容来自本地数据，仍避免拼出破损标记 */
        function escapeText(value) {
            return String(value == null ? '' : value)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        }

        /** 查询某字符对应的本地素材文件；无素材返回空字符串 */
        exports.getCarrierAsset = resolveAsset;

        /** 映射表条目数（供自检/验证脚本使用） */
        exports.assetCount = Object.keys(TWEMOJI_MAP).length;

        /**
         * 解析词条在泡泡上使用的图标。
         * 有 emoji 直接用；emoji 为空或缺失时回退到皮肤图标池 / 通用默认图标，
         * 避免部分汉字、词语等题目只剩文字、没有泡泡图标。
         * @param {{emoji?: string}} item
         * @param {string[]} [fallbackPool] 默认图标池（通常传当前皮肤的 flying）
         * @returns {string}
         */
        exports.resolveCarrierEmoji = function (item, fallbackPool) {
            if (!item) return '';
            if (item.emoji) return item.emoji;
            return pickFallbackEmoji(fallbackPool);
        };

        /**
         * 单行文字「测量后定字号」：把文字宽度压进可用宽度，结果写入 CSS 变量。
         *
         * 选「渲染后测量」而不是 canvas.measureText：
         * 1. 正文字体是自托管 Andika + font-display: swap，canvas 需要自己维护
         *    font 简写字符串，字体回退/字重/字距一旦变化就会与真实排版漂移；
         * 2. 直接读 scrollWidth 用的是浏览器最终排版结果，天然覆盖 nowrap 换行、
         *    字重、字体回退等所有因素，也不需要处理字体加载时序（静态布局已有
         *    fonts.ready 后的幂等重排）。
         * 代价是每次调用触发一次强制布局；单批泡泡 ≤12 个，档位/收缩迭代若干轮，成本可接受。
         *
         * 前置条件：元素必须已经是 white-space: nowrap，scrollWidth 才等于单行宽度。
         *
         * @param {HTMLElement} el 需要测量的元素（文字容器）
         * @param {number} [availWidth] 可用宽度；省略或 ≤0 时取 el.clientWidth
         * @param {{floor?:number, property?:string, target?:HTMLElement}} [options]
         *        floor 缩放下限（默认 0.5）；property 写入的 CSS 变量名（默认 --fit-scale）；
         *        target 变量写入的目标元素（默认 el，需要让兄弟节点共享时传父容器）
         * @returns {number} 实际应用的缩放（floor–1）
         */
        exports.fitTextToWidth = function (el, availWidth, options) {
            if (!el) return 1;
            const opts = options || {};
            const floor = Number.isFinite(opts.floor) ? Math.max(0.1, opts.floor) : 0.5;
            const prop = opts.property || '--fit-scale';
            const target = opts.target || el;

            // 复位到 1 再测，保证拿到的是未缩放的单行原始宽度
            target.style.setProperty(prop, '1');
            const natural = el.scrollWidth || 0;
            const avail = Number(availWidth) > 0 ? Number(availWidth) : el.clientWidth;
            if (!natural || !avail) return 1;

            // 已经装得下（含 scrollWidth 取整误差）就保持 1，避免无谓缩小
            if (natural <= avail + 0.5) {
                target.style.setProperty(prop, '1');
                return 1;
            }

            // 需要收缩：留 0.5px 舍入余量，避免取整后仍差一点点导致溢出
            const scale = Math.max(floor, Math.min(1, (avail - 0.5) / natural));
            target.style.setProperty(prop, scale.toFixed(3));
            return scale;
        };

        /**
         * 渲染飞行物载体
         * @param {string} emoji 载体字符（空字符串表示该题不配图，由调用方走纯文字卡片）
         * @returns {string} 可直接写入 innerHTML 的 HTML 字符串；空字符串表示无载体
         */
        exports.renderCarrier = function (emoji) {
            if (!emoji) return '';
            const gradientId = 'ft-bubble-' + (++_uid);
            const glyph = escapeText(emoji);
            const file = resolveAsset(emoji);
            let art;
            if (file) {
                art = '<img class="carrier-img" src="' + TWEMOJI_BASE + file + '" alt=""'
                    + ' draggable="false">'
                    + '<span class="carrier-emoji">' + glyph + '</span>';
            } else {
                art = '<span class="carrier-emoji">' + glyph + '</span>';
            }
            return '<span class="carrier-stack' + (file ? ' carrier-stack--art' : '') + '">'
                + '<svg class="carrier-bubble" viewBox="0 0 100 100" width="1em" height="1em"'
                + ' aria-hidden="true" focusable="false">'
                + '<defs><radialGradient id="' + gradientId + '" cx="35%" cy="28%" r="78%">'
                + '<stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.9"/>'
                + '<stop offset="55%" stop-color="#EAF8FF" stop-opacity="0.8"/>'
                + '<stop offset="100%" stop-color="#CDEBFF" stop-opacity="0.7"/>'
                + '</radialGradient></defs>'
                + '<circle cx="50" cy="50" r="47" fill="url(#' + gradientId + ')"'
                + ' stroke="#FFFFFF" stroke-width="5" stroke-opacity="0.9"/>'
                + '<ellipse cx="34" cy="27" rx="13" ry="7" fill="#FFFFFF" opacity="0.7"/>'
                + '</svg>'
                + art
                + '</span>';
        };

        // 素材加载失败：隐藏破图，露出字符兜底。
        // img 的 error 事件不冒泡，故在捕获阶段监听；只处理载体图片。
        if (typeof document !== 'undefined' && !document.__ftCarrierErrorBound) {
            document.__ftCarrierErrorBound = true;
            document.addEventListener('error', function (event) {
                const target = event.target;
                if (!target || !target.classList || !target.classList.contains('carrier-img')) return;
                target.style.display = 'none';
                const stack = target.parentNode;
                if (stack && stack.classList) stack.classList.add('carrier-art-failed');
            }, true);
        }

        // 兼容旧全局调用
        window.renderCarrier = exports.renderCarrier;
    });
})();
