// ====== utils.js — 通用工具函数 ======
(function () {
    'use strict';

    App.register('utils', function (exports) {

        /** 随机选一个 */
        exports.randPick = function (arr) {
            return arr[Math.floor(Math.random() * arr.length)];
        };

        /**
         * 英文随机大小写（帮助孩子认识大小写）
         * 单个字母：大写/小写各 50%；单词：全大写/全小写/首字母大写 各 1/3
         * 含非英文字符（中文、空格、数字等）则原样返回
         */
        exports.randomizeCase = function (text) {
            if (!text || typeof text !== 'string') return text;
            if (!/^[A-Za-z]+(?:[ -][A-Za-z]+)*$/.test(text)) return text;
            const isSingle = text.length === 1;
            const r = Math.random();
            if (isSingle) return r < 0.5 ? text.toUpperCase() : text.toLowerCase();
            if (r < 0.34) return text.toUpperCase();
            if (r < 0.67) return text.toLowerCase();
            return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
        };

        /** Fisher-Yates 洗牌 */
        exports.shuffle = function (arr) {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        };

        /** 数值夹取到 [min, max] */
        exports.clamp = function (n, min, max) { return Math.max(min, Math.min(max, n)); };

        /** 与游戏/拼句一致的弱规范化比较：去空白 + 小写 */
        exports.sameText = function (a, b) {
            return String(a == null ? '' : a).trim().toLowerCase()
                === String(b == null ? '' : b).trim().toLowerCase();
        };

        /** 主题 id → 语言前缀（zh- / en-） */
        exports.langFromId = function (id) { return String(id || '').startsWith('en-') ? 'en' : 'zh'; };

        /** 从 `lang-key` 形式的 id 中去掉语言前缀 */
        exports.keyFromId = function (id, lang) {
            const s = String(id || '');
            const prefix = (lang || exports.langFromId(s)) + '-';
            return s.startsWith(prefix) ? s.slice(prefix.length) : s;
        };

        /** 判断是否移动设备 */
        exports.isMobile = function () {
            return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
                || (window.innerWidth < 900);
        };

        /** 安全读取 localStorage */
        exports.storageGet = function (key, fallback) {
            try {
                const v = localStorage.getItem(key);
                return v === null ? fallback : v;
            } catch (_e) {
                return fallback;
            }
        };

        /** 安全写 localStorage — 返回是否写入成功，失败时输出错误而非静默忽略 */
        exports.storageSet = function (key, value) {
            try {
                localStorage.setItem(key, value);
                return true;
            } catch (e) {
                console.error('[utils] localStorage 写入失败:', key, e);
                return false;
            }
        };

        /** 安全删除 localStorage 条目 */
        exports.storageRemove = function (key) {
            try { localStorage.removeItem(key); } catch (_e) { /* ignore */ }
        };

        /** 防抖 */
        exports.debounce = function (fn, ms) {
            let t;
            return function () {
                const ctx = this, args = arguments;
                clearTimeout(t);
                t = setTimeout(() => fn.apply(ctx, args), ms);
            };
        };

        /** 节流 */
        exports.throttle = function (fn, ms) {
            let last = 0;
            return function () {
                const now = Date.now();
                if (now - last >= ms) {
                    last = now;
                    fn.apply(this, arguments);
                }
            };
        };

        /** DOM 快捷方法 */
        exports.$ = function (id) { return document.getElementById(id); };
        exports.qsa = function (sel) { return document.querySelectorAll(sel); };

    });
})();
