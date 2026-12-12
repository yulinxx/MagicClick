// ====== render.js — 将 item 渲染成 HTML 字符串（ruby 拼音、pair 对等）======
(function () {
    'use strict';

    App.register('render', function (exports) {

        /** 游戏背景少量浮动表情；纯装饰，不参与出题、碰撞或语音。 */
        const AMBIENT_DECORATIONS = [
            { emoji: '😊', slot: 'bottom-left', left: '4%', bottom: '8%', duration: '10s', delay: '-1s' },
            { emoji: '🎈', slot: 'bottom-left-inner', left: '18%', bottom: '17%', duration: '12s', delay: '-4s' },
            { emoji: '🌟', slot: 'middle', left: '46%', top: '48%', duration: '9s', delay: '-2s' },
            { emoji: '🦋', slot: 'middle-right', left: '58%', bottom: '15%', duration: '11s', delay: '-5s' },
            { emoji: '😄', slot: 'right-middle', right: '12%', top: '55%', duration: '10s', delay: '-3s' },
            { emoji: '🌸', slot: 'bottom-right', right: '6%', bottom: '28%', duration: '13s', delay: '-6s' },
        ];

        /** 可复用 HTML：所有动态 / 静态 / 级数 / 横竖屏入口共享同一背景组件。 */
        exports.ambientDecorHTML = function () {
            return AMBIENT_DECORATIONS.map(item => {
                const positions = ['left', 'right', 'top', 'bottom']
                    .filter(key => item[key] != null)
                    .map(key => `${key}:${item[key]}`)
                    .join(';');
                const style = `${positions};--ambient-duration:${item.duration};--ambient-delay:${item.delay}`;
                return `<span class="ambient-emoji" data-slot="${esc(item.slot)}" style="${esc(style)}">${esc(item.emoji)}</span>`;
            }).join('');
        };

        /** 挂载一次；不重建、不拦截点击、不影响飞行物或静态卡片布局。 */
        exports.mountAmbientDecor = function (stage) {
            if (!stage || stage.querySelector('.ambient-decor')) return null;
            const layer = document.createElement('div');
            layer.className = 'ambient-decor';
            layer.setAttribute('aria-hidden', 'true');
            layer.innerHTML = exports.ambientDecorHTML();
            stage.insertBefore(layer, stage.firstChild || null);
            return layer;
        };

        /** HTML 转义，避免内容注入（数据可信但以后接 CMS） */
        function esc(s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            }[c]));
        }
        /** 统一取 Chinese meaning / 中文释义；兼容常见字段名，未提供时不假造翻译。 */
        exports.chineseMeaning = function (item) {
            item = item || {};
            const candidates = [
                item.meaningZh, item.meaningCn, item.zhMeaning, item.meaning_zh,
                item.meaningZH, item.chineseMeaning, item.zh
            ];
            for (const value of candidates) {
                if (value == null) continue;
                const text = String(value).trim();
                if (text) return text;
            }
            const fallback = String(item.meaning || '').trim();
            if (/[\u4e00-\u9fa5]/.test(fallback)) return fallback;
            return '';
        };

        exports.esc = esc;

        /** 全局「显示拼音」开关；未初始化时保持默认显示。 */
        function pinyinEnabled() {
            const state = App.get('state');
            return !state || state.get('showPinyin') !== false;
        }
        exports.pinyinEnabled = pinyinEnabled;

        /**
         * 生成 <ruby> 带拼音的 HTML
         * @param {string} text 汉字/字符
         * @param {string} pinyin 拼音（空格分隔，或整体）
         */
        exports.makeRuby = function (text, pinyin) {
            const rawText = String(text == null ? '' : text);
            if (!pinyinEnabled()) return esc(rawText);

            const rawPinyin = String(pinyin == null ? '' : pinyin).trim();
            if (!rawPinyin) return esc(rawText);
            const chars = Array.from(rawText);
            const pinyins = rawPinyin.split(/\s+/);
            if (chars.length === pinyins.length && chars.length > 0) {
                // 每个字独立一个 <ruby>：显式 <rb> 汉字 + <rt> 拼音，避免只剩拼音/被压没
                return chars.map((c, i) => `<ruby><rb>${esc(c)}</rb><rt>${esc(pinyins[i])}</rt></ruby>`).join('');
            }
            return `<ruby><rb>${esc(rawText)}</rb><rt>${esc(rawPinyin)}</rt></ruby>`;
        };

        /**
         * 拼词语题面：始终按完整词的位置数量渲染，未揭示的位置逐个显示 `?`。
         * revealedIndexes 包含初始提示位置和已经选对的位置，`?` 不进入朗读与判题。
         */
        exports.pairWordPromptHTML = function (parts, pinyins, revealedIndexes, separator = '') {
            const list = Array.isArray(parts) ? parts : [];
            const pyList = Array.isArray(pinyins) ? pinyins : [];
            const revealed = new Set((Array.isArray(revealedIndexes) ? revealedIndexes : []).map(Number));
            return list.map((part, index) => {
                const isRevealed = revealed.has(index);
                if (!isRevealed) {
                    return `<span class="pair-word-placeholder" data-part-index="${index}" aria-label="Missing part ${index + 1}">?</span>`;
                }
                const text = String(part == null ? '' : part);
                const pinyin = String(pyList[index] || '').trim();
                const content = pinyin ? exports.makeRuby(text, pinyin) : esc(text);
                return `<span class="pair-word-part" data-part-index="${index}">${content}</span>`;
            }).join(separator);
        };

        /**
         * 泡泡里的中文词：两排结构——上排拼音、下排汉字（学汉字单字时天然上下对齐）。
         * 不能直接复用 makeRuby —— .flying-label 是纵向 flex，多个 <ruby>
         * 会各自成为 flex item，把「广 播」竖着摞起来，拼音也被夹在字之间。
         */
        exports.makeBubbleRuby = function (text, pinyin) {
            const chars = Array.from(String(text == null ? '' : text));
            const pinyins = String(pinyin == null ? '' : pinyin).trim().split(/\s+/).filter(Boolean);
            if (!chars.length) return '';
            const charHTML = chars.map(c => `<span class="bubble-ruby-char">${esc(c)}</span>`).join('');
            if (!pinyins.length || !pinyinEnabled()) {
                return `<span class="bubble-ruby bubble-ruby--chars-only"><span class="bubble-ruby-chars">${charHTML}</span></span>`;
            }
            // 逐字拼音数量匹配时用网格按列对齐：每个拼音正对下方汉字；
            // 数量不匹配时整串拼音独占上排，不丢掉任何注音。
            const matched = pinyins.length === chars.length;
            const pinyinHTML = (matched ? pinyins : [pinyins.join(' ')])
                .map(p => `<span class="bubble-ruby-pinyin-item">${esc(p)}</span>`).join('');
            const cls = matched ? 'bubble-ruby' : 'bubble-ruby bubble-ruby--mismatch';
            return `<span class="${cls}" style="--ruby-cols:${matched ? chars.length : 1}">`
                + `<span class="bubble-ruby-pinyin">${pinyinHTML}</span>`
                + `<span class="bubble-ruby-chars">${charHTML}</span></span>`;
        };

        /**
         * 把 item 渲染成 label（目标大字 or 飞行物下方标签）
         * @param {object} item 数据项
         * @param {string} [displayText] 覆盖显示文字（如繁体转换后）
         */
        exports.itemToLabelHTML = function (item, displayText) {
            // pair 模式 — 左右对照
            if (item.left && item.right) {
                const leftRuby = item.leftPinyin ? exports.makeRuby(item.left, item.leftPinyin) : esc(item.left);
                const rightRuby = item.rightPinyin ? exports.makeRuby(item.right, item.rightPinyin) : esc(item.right);
                return `<span class="pair-label">${leftRuby} ↔ ${rightRuby}</span>`;
            }
            return exports.bubbleLabelHTML(item, displayText);
        };

        /**
         * 该词条是否显示拼音注音。
         * 「学数字」全是阿拉伯数字（0、1、2…），不需要再在下方标拼音；
         * 朗读仍走 item.word（零/一/二），与本函数无关。
         */
        exports.displayPinyin = function (item) {
            if (!pinyinEnabled()) return '';
            const state = App.get('state');
            const topic = state && state.get('currentTopic');
            if (topic && topic.id === 'zh-numbers') return '';
            return (item && item.pinyin) || '';
        };

        /**
         * 泡泡/题面标签统一渲染（v3.0）：
         *  - 中文词条：受 showPinyin 控制是否显示拼音注音；
         *  - 英文词条：受 showWordZh 控制是否在下方显示中文释义。
         * 判定完全依赖 dataset.itemText，辅助信息只是视觉层，不影响对错。
         */
        exports.bubbleLabelHTML = function (item, displayText) {
            item = item || {};
            const state = App.get('state');
            const text = esc(displayText || item.text || '');
            const isZh = state && state.get('language') === 'zh';
            const pinyin = exports.displayPinyin(item);
            // 中文拼音：可关闭。泡泡内用两行结构（汉字一行、拼音下一行），
            // 避免多个 <ruby> 被 .flying-label 的纵向 flex 排成一列。
            if (isZh && pinyin && (!state || state.get('showPinyin') !== false)) {
                return exports.makeBubbleRuby(displayText || item.text, pinyin);
            }
            // 英文单词中文释义：默认显示，可关闭；兼容常见中文释义字段，但不凭空造译。
            const meaning = exports.chineseMeaning(item);
            const zh = (!isZh && meaning && state && state.get('showWordZh') !== false)
                ? `<span class="word-zh">${esc(meaning)}</span>` : '';
            if (zh) return `<span class="word-label">${text}${zh}</span>`;
            return `<span>${text}</span>`;
        };

        // 兼容旧全局
        window.makeRuby = exports.makeRuby;
        window.itemToLabelHTML = exports.itemToLabelHTML;

        /**
         * v2.6：汉字字符统一渲染（两行：上=汉字，下=拼音）
         * @param {string} char 汉字字符，如 "一"
         * @param {string} pinyin 拼音（含声调），如 "yī"
         * @returns {string} HTML 字符串
         */
        exports.renderHanziWithPinyin = function (char, pinyin) {
            const c = char || '';
            const p = pinyin || '';
            const pinyinHtml = p && pinyinEnabled() ? `<span class="hanzi-pinyin">${esc(p)}</span>` : '';
            return `<div class="hanzi-cell"><span class="hanzi-char">${esc(c)}</span>${pinyinHtml}</div>`;
        };
        window.renderHanziWithPinyin = exports.renderHanziWithPinyin;

        /** 分数上下结构（统一 `.math-frac` 输出 + esc + 可选 extraClass） */
        exports.fractionHTML = function (n, d, extraClass) {
            const extra = extraClass ? ' ' + extraClass : '';
            return `<span class="math-frac${extra}"><span>${esc(n)}</span><span>${esc(d)}</span></span>`;
        };

        /** 分数统一渲染成上下结构；不是分数时原样输出 */
        exports.mathFractionHTML = function (text) {
            const s = String(text == null ? '' : text).trim();
            const m = s.match(/^(-?\d+)\/(\d+)$/);
            if (!m) return `<span>${esc(s)}</span>`;
            return exports.fractionHTML(m[1], m[2], 'math-frac-bubble');
        };
        window.mathFractionHTML = exports.mathFractionHTML;

    });
})();
