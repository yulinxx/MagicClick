// @ts-check
// ====== rush-timer.js — 限时冲刺每题倒计时 ======
// 从 game.js 搬出；game 保留 clearRushTimer / startRushTimer 门面转发。
// onTimeout 由装配方注入，避免本模块反向依赖 game。

(function () {
    'use strict';

    App.register('rushTimer', /** @param {any} exports @param {any} App */ function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const modes = App.get('modes');

        /** @type {ReturnType<typeof setTimeout> | null} */
        let _rushTimer = null;
        let _rushSession = 0;   // 会话令牌，换题/换局后旧计时失效
        /** @type {(() => void) | null} */
        let _onTimeout = null;

        /**
         * 注入超时行为（game 接计数/反馈/换题）
         * @param {{ onTimeout?: () => void }} [options]
         */
        function configure(options) {
            if (options && typeof options.onTimeout === 'function') _onTimeout = options.onTimeout;
        }

        /** 清理当前倒计时（换题/换局/退出时调用） */
        function clearRushTimer() {
            _rushSession++;
            if (_rushTimer) { clearTimeout(_rushTimer); _rushTimer = null; }
            const bar = utils.$('rush-timer');
            if (bar) bar.remove();
        }

        /** 为当前题启动倒计时；未声明 timer 的玩法直接返回 */
        function startRushTimer() {
            const timer = modes.getCapability ? modes.getCapability('timer') : {};
            if (!timer.seconds || !state.get('gameActive')) {
                // 从限时题切到普通题时必须作废旧会话并移除上一题倒计时。
                if (_rushTimer) clearRushTimer();
                return;
            }
            const sec = Number(timer.seconds);
            clearRushTimer();
            const mySession = _rushSession;

            let bar = utils.$('rush-timer');
            if (!bar) {
                bar = document.createElement('div');
                bar.id = 'rush-timer';
                bar.setAttribute('aria-hidden', 'true');
                const track = document.createElement('div');
                track.className = 'rush-track';
                const fill = document.createElement('div');
                fill.className = 'rush-fill';
                track.appendChild(fill);
                bar.appendChild(track);
                // 贴在 game-header 底部，避免与返回/暂停按钮及题面重叠
                (document.querySelector('.game-header') || utils.$('stage')).appendChild(bar);
            }
            // 重启进度动画：先归零再强制回流，再从满走到空
            const fill = bar.querySelector('.rush-fill');
            if (fill) {
                fill.style.transition = 'none';
                fill.style.width = '100%';
                void fill.offsetWidth;
                fill.style.transition = `width ${sec}s linear`;
                fill.style.width = '0%';
            }
            bar.classList.remove('rush-urgent');
            const urgentTimer = setTimeout(() => {
                if (_rushSession === mySession && bar) bar.classList.add('rush-urgent');
            }, Math.max(0, (sec - 2) * 1000));

            _rushTimer = setTimeout(() => {
                clearTimeout(urgentTimer);
                if (_rushSession !== mySession) return;
                if (!state.get('gameActive') || state.get('paused')) return;
                if (!modes.getCapability?.('timer')?.seconds) return;
                clearRushTimer();
                if (_onTimeout) _onTimeout();
            }, sec * 1000);
        }

        exports.configure = configure;
        exports.clear = clearRushTimer;
        exports.start = startRushTimer;
    });
})();
