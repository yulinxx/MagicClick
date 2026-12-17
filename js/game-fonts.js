// @ts-check
// ====== game-fonts.js — 每局随机字体（只改视觉，不改题目 / 判定 / 音频） ======
(function () {
    'use strict';

    App.register('gameFonts', /** @param {any} exports @param {any} App */ function (exports, App) {
        const actions = App.get('gameActions');
        const LATIN_FALLBACK = "'Chalkboard SE', 'Comic Sans MS', 'Marker Felt', cursive, sans-serif";
        const CJK_SANS = "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Heiti SC', sans-serif";
        const CJK_KAI = "'Kaiti SC', 'STKaiti', 'KaiTi', 'PingFang SC', 'Microsoft YaHei', serif";

        // 仅保留 3 种、风格差异明显：识字友好拉丁+中英混排 / 中文黑体 / 中文楷体
        const GAME_FONTS = [
            {
                id: 'andika',
                label: 'Andika（识字体）',
                family: `'Andika', ${LATIN_FALLBACK.replace(/,\s*cursive.*$/, '')}, ${CJK_SANS}`,
                loadFamily: 'Andika'
            },
            {
                id: 'cjk-sans',
                label: '黑体',
                family: CJK_SANS
            },
            {
                id: 'cjk-kai',
                label: '楷体',
                family: CJK_KAI
            }
        ];

        function pickRandomGameFont() {
            if (!GAME_FONTS.length) return null;
            return GAME_FONTS[Math.floor(Math.random() * GAME_FONTS.length)];
        }

        function relayout() {
            const run = () => {
                App.get('hints')?.relayout?.();
                App.get('spawn')?.reflowVisible?.();
                App.get('staticLayout')?.relayout?.();
                App.get('utilsGame')?.positionBuildHint?.();
                actions.run('reflowFontMetrics');
            };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
            else run();
        }

        /** 每局调用一次；返回选中的字体，便于测试 / 调试。 */
        function applyRandomGameFont() {
            if (typeof document === 'undefined') return null;
            const gs = document.getElementById('game-screen');
            if (!gs) return null;

            const picked = pickRandomGameFont();
            if (!picked) return null;
            const pickedAny = /** @type {any} */ (picked);

            gs.style.setProperty('--game-font-family', picked.family);
            gs.dataset.gameFont = picked.id;
            gs.dataset.gameFontLabel = picked.label;

            const fonts = document.fonts;
            const loadFamily = pickedAny.loadFamily;
            const styleReady = pickedAny.loadCss ? Promise.resolve().then(pickedAny.loadCss).catch(() => {}) : Promise.resolve();
            const loaded = styleReady.then(() => {
                if (loadFamily && fonts && typeof fonts.load === 'function') {
                    return fonts.load(`16px "${loadFamily}"`, '汉字 Aa 123 太阳');
                }
            }).catch(() => {});

            const ready = fonts && fonts.ready ? Promise.resolve(fonts.ready) : Promise.resolve();
            Promise.allSettled([loaded, ready]).then(relayout).catch(relayout);
            relayout();
            return picked;
        }

        function clearGameFont() {
            if (typeof document === 'undefined') return;
            const gs = document.getElementById('game-screen');
            if (!gs) return;
            gs.style.removeProperty('--game-font-family');
            delete gs.dataset.gameFont;
            delete gs.dataset.gameFontLabel;
        }

        exports.GAME_FONTS = GAME_FONTS;
        exports.pickRandomGameFont = pickRandomGameFont;
        exports.applyRandomGameFont = applyRandomGameFont;
        exports.clearGameFont = clearGameFont;
    });
})();
