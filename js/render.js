// ====== render.js — 将 item 渲染成 HTML 字符串（ruby 拼音、pair 对等）======
(function () {
    'use strict';

    App.register('render', function (exports) {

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

        /**
         * 生成 <ruby> 带拼音的 HTML
         * @param {string} text 汉字/字符
         * @param {string} pinyin 拼音（空格分隔，或整体）
         */
        exports.makeRuby = function (text, pinyin) {
            const chars = text.split('');
            const pinyins = pinyin.trim().split(/\s+/);
            if (chars.length === pinyins.length && chars.length > 0) {
                // 每个字独立一个 <ruby>：显式 <rb> 汉字 + <rt> 拼音，避免只剩拼音/被压没
                return chars.map((c, i) => `<ruby><rb>${esc(c)}</rb><rt>${esc(pinyins[i])}</rt></ruby>`).join('');
            }
            return `<ruby><rb>${esc(text)}</rb><rt>${esc(pinyin)}</rt></ruby>`;
        };

        /**
         * 拼词语题面：在已提示部分的前 / 后位置显示红色 `?`，标出还需要选哪些位置。
         * `?` 仅用于视觉提示，不改变朗读、判题或题面纯文本。
         */
        exports.pairWordPromptHTML = function (prompt, pinyin, options = {}) {
            const beforeHTML = options.before
                ? '<span class="pair-word-placeholder pair-word-placeholder--before" aria-label="选择前面的词">?</span>'
                : '';
            const afterHTML = options.after
                ? '<span class="pair-word-placeholder pair-word-placeholder--after" aria-label="选择后面的词">?</span>'
                : '';
            const promptText = String(prompt || '');
            const pinyinText = String(pinyin || '').trim();
            const promptHTML = pinyinText ? exports.makeRuby(promptText, pinyinText) : esc(promptText);
            return `${beforeHTML}${promptHTML}${afterHTML}`;
        };

        /**
         * 泡泡里的中文词：汉字横排成一行，拼音整行放在下一行。
         * 不能直接复用 makeRuby —— .flying-label 是纵向 flex，多个 <ruby>
         * 会各自成为 flex item，把「广 播」竖着摞起来，拼音也被夹在字之间。
         */
        exports.makeBubbleRuby = function (text, pinyin) {
            const chars = Array.from(String(text == null ? '' : text));
            const pinyins = String(pinyin == null ? '' : pinyin).trim().split(/\s+/).filter(Boolean);
            if (!chars.length) return '';
            const charHTML = chars.map(c => `<span class="bubble-ruby-char">${esc(c)}</span>`).join(' ');
            if (!pinyins.length) {
                return `<span class="bubble-ruby">${charHTML}</span>`;
            }
            // 单行模式：汉字和拼音在同一行，中间用空格分隔
            // 逐字拼音数量匹配时每个拼音独立一格，和上方汉字一一对应；
            // 否则整串拼音作为一行显示，不丢掉任何注音。
            const pinyinHTML = (pinyins.length === chars.length ? pinyins : [pinyins.join(' ')])
                .map(p => `<span class="bubble-ruby-pinyin-item">${esc(p)}</span>`).join(' ');
            return `<span class="bubble-ruby">${charHTML} ${pinyinHTML}</span>`;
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
            // 英文单词中文释义：默认显示，可关闭
            const zh = (!isZh && item.zh && state && state.get('showWordZh') !== false)
                ? `<span class="word-zh">${esc(item.zh)}</span>` : '';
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
            const pinyinHtml = p ? `<span class="hanzi-pinyin">${p}</span>` : '';
            return `<div class="hanzi-cell"><span class="hanzi-char">${c}</span>${pinyinHtml}</div>`;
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
