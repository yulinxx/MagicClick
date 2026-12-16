// @ts-check
// ====== events.js — 极简 EventBus（模块解耦）======
(function () {
    'use strict';

    App.register('events', /** @param {any} exports */ function (exports) {
        /** @typedef {(payload?: any) => void} Listener */

        /** @type {Record<string, Listener[]>} */
        const listeners = {};

        /**
         * 订阅事件
         * @param {string} event
         * @param {Listener} fn
         * @returns {() => void} 注销函数
         */
        exports.on = function (event, fn) {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(fn);
            // 返回注销函数，方便临时订阅后清理
            return function () { exports.off(event, fn); };
        };

        /**
         * 取消订阅
         * @param {string} event
         * @param {Listener} fn
         */
        exports.off = function (event, fn) {
            if (!listeners[event]) return;
            listeners[event] = listeners[event].filter(f => f !== fn);
        };

        /**
         * 发布事件
         * @param {string} event
         * @param {any} [payload]
         */
        exports.emit = function (event, payload) {
            if (!listeners[event]) return;
            // 复制一份防止迭代中修改数组
            const snapshot = listeners[event].slice();
            snapshot.forEach(fn => {
                try { fn(payload); } catch (e) { console.error('[EventBus]', event, e); }
            });
        };

        /**
         * 一次性订阅
         * @param {string} event
         * @param {Listener} fn
         */
        exports.once = function (event, fn) {
            /** @param {any} payload */
            const wrapper = function (payload) {
                fn(payload);
                exports.off(event, wrapper);
            };
            exports.on(event, wrapper);
        };

        // ====== 预定义的事件常量（唯一事件名来源）======
        // 所有 emit/on 都必须引用这里的常量，避免同一事件出现两种字符串写法。
        exports.EVENTS = {
            // 生命周期
            APP_READY: 'app:ready',
            // 屏幕切换
            SCREEN_CHANGE: 'screen:change',
            LANGUAGE_CHANGE: 'language:change',
            // 游戏流程
            GAME_START: 'game:start',
            GAME_END: 'game:end',
            GAME_PAUSE: 'game:pause',
            GAME_RESUME: 'game:resume',
            TARGET_CHANGE: 'target:change',
            SKIN_CHANGE: 'skin:change',
            // 判定结果
            CORRECT: 'answer:correct',
            WRONG: 'answer:wrong',
            // 设置变更
            SETTING_CHANGE: 'setting:change',
            // 金币
            COINS_CHANGE: 'coins:change',
            // 进度
            PROGRESS_UPDATE: 'progress:update',
            PROGRESS_EASYWORD: 'progress:easyword'
        };

    });
})();
