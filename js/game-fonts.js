// ====== game-fonts.js — 每局随机字体（只改视觉，不改题目 / 判定 / 音频） ======
(function () {
    'use strict';

    App.register('gameFonts', function (exports, App) {
        const FALLBACK = "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";
        const LATIN_FALLBACK = "'Chalkboard SE', 'Comic Sans MS', 'Marker Felt', sans-serif";

        /** 本地打包字体；不依赖系统是否安装，也不访问远程字体服务。 */
        const GAME_FONTS = [
            {
                id: 'andika',
                label: 'Andika',
                family: `'Andika', ${LATIN_FALLBACK.replace('sans-serif', FALLBACK)}`,
                loadFamily: 'Andika'
            },
            {
                id: 'zcool-kuaile',
                label: '快乐体',
                family: `'ZCOOL KuaiLe', ${FALLBACK}`,
                loadFamily: 'ZCOOL KuaiLe'
            },
            {
                id: 'zcool-xiaowei',
                label: '小魏体',
                family: `'ZCOOL XiaoWei', ${FALLBACK}`,
                loadFamily: 'ZCOOL XiaoWei',
                loadCss: () => import('../assets/fonts/zcool-xiaowei.css')
            },
            {
                id: 'zcool-qingke-huangyou',
                label: '黄油体',
                family: `'ZCOOL QingKe HuangYou', ${FALLBACK}`,
                loadFamily: 'ZCOOL QingKe HuangYou',
                loadCss: () => import('../assets/fonts/zcool-qingke-huangyou.css')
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
                App.get('game')?.reflowFontMetrics?.();
            };
            // 不因字体重新出题；只重新测量现有题面 / 槽位 / 泡泡。
            // 不调用 updateTargetDisplay，避免清掉 `.pair-word-meaning` / 重建题面。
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

            gs.style.setProperty('--game-font-family', picked.family);
            gs.dataset.gameFont = picked.id;
            gs.dataset.gameFontLabel = picked.label;

            const fonts = document.fonts;
            // 字体 CSS 只在选中该字体时才加载（首屏不解析全部 @font-face）。
            const styleReady = picked.loadCss ? Promise.resolve().then(picked.loadCss).catch(() => {}) : Promise.resolve();
            const loaded = styleReady.then(() => {
                if (fonts && typeof fonts.load === 'function') {
                    // 用汉字 + 拉丁字母检查，避免只加载 ASCII 子集。
                    return fonts.load(`16px "${picked.loadFamily}"`, '汉字 Aa 123 太阳');
                }
            }).catch(() => {});

            const ready = fonts && fonts.ready ? Promise.resolve(fonts.ready) : Promise.resolve();
            Promise.allSettled([loaded, ready]).then(relayout).catch(relayout);
            // 字体 swap 先按 fallback 重测一次；字体真正加载后再测一次。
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
