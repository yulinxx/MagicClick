// ====== skins/neon.js — 霓虹夜市皮肤 ======
// 夜色城市 + 霓虹灯牌字，飞行物变成会发光的招牌。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'neon',
        name: '霓虹夜市',
        access: { minTier: 'free' },
        flying: ['🏮', '🌃', '✨'],
        motion: 'neon-float'
    });
})();
