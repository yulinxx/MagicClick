// @ts-check
// ====== teardown.js — 共享清场（DRY：结束 / 退出 / 重开 / 暂停恢复） ======
// 只抽重复的副作用清理；游戏状态机字段（_currentTarget / _locked / _session）
// 仍由 game.js 持有，避免把核心状态搬到两个地方。

(function () {
    'use strict';

    App.register('teardown', /** @param {any} exports @param {any} App */ function (exports, App) {
        const utils = App.get('utils');

        /**
         * 清临时 DOM（missile / fx / rush / toast... 只移除节点，不改状态）
         * @param {string} [selector]
         */
        function removeTemporaryNodes(selector) {
            utils.qsa(selector || '.missile, .fx-temp').forEach((/** @type {any} */ n) => n.remove());
        }

        function disableFighter() {
            const fighter = App.get('fighter');
            if (fighter && typeof fighter.disable === 'function') fighter.disable();
        }

        /** 拼句槽位 + 排序遗留 + 相关 class */
        function clearPhraseUi() {
            utils.$('phrase-slot-panel')?.remove();
            utils.$('order-panel')?.remove();
            utils.$('order-hint')?.remove();
            utils.$('game-screen')?.classList.remove('phrase-mode', 'order-hint-visible');
        }

        function clearGameSkin() {
            const config = App.get('config');
            (config.SKINS || []).forEach((/** @type {any} */ s) => utils.$('game-screen')?.classList.remove('skin-' + s.id));
            utils.$('skin-badge')?.remove();
        }

        /** @param {string[]} [ids] */
        function hideOverlays(ids) {
            const list = ids || ['pause-screen', 'end-screen', 'settings-panel'];
            list.forEach((/** @type {string} */ id) => utils.$(id)?.classList.add('hidden'));
        }

        function hideSkipButton() {
            utils.$('skip-target-btn')?.classList.add('hidden');
        }

        function clearGamePaused() {
            utils.$('game-screen')?.classList.remove('game-paused');
        }

        function clearTargetDisplayHidden() {
            utils.$('target-display')?.classList.add('hint-hidden');
        }

        function clearLevelToast() {
            utils.$('level-switch-toast')?.remove();
        }

        /**
         * 常见组合：停 spawn/audio/hints/flying/static + 临时节点 + fighter + 暂停态
         * @param {{ transientSelector?: string, hintHidden?: boolean }} [options]
         */
        function stopGameSurface(options) {
            const o = Object.assign({ transientSelector: '.missile, .fx-temp', hintHidden: false }, options || {});
            App.get('spawn').stopContinuousSpawn();
            App.get('audio').forceStop();
            App.get('hints').clearHint();
            App.get('spawn').clearFlyingItems();
            App.get('staticLayout')?.stop?.();
            removeTemporaryNodes(o.transientSelector);
            clearGamePaused();
            disableFighter();
            if (o.hintHidden) clearTargetDisplayHidden();
            hideSkipButton();
        }

        exports.removeTemporaryNodes = removeTemporaryNodes;
        exports.disableFighter = disableFighter;
        exports.clearPhraseUi = clearPhraseUi;
        exports.clearGameSkin = clearGameSkin;
        exports.hideOverlays = hideOverlays;
        exports.hideSkipButton = hideSkipButton;
        exports.clearGamePaused = clearGamePaused;
        exports.clearTargetDisplayHidden = clearTargetDisplayHidden;
        exports.clearLevelToast = clearLevelToast;
        exports.stopGameSurface = stopGameSurface;
    });
})();
