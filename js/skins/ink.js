// ====== skins/ink.js — 水墨卷轴皮肤 ======
// 宣纸底 + 墨色字 + 朱红印，飞行物像落在纸上的小纸条。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'ink',
        name: '水墨卷轴',
        access: { minTier: 'free' },
        flying: ['🖌️', '🏔️', '🍃'],
        motion: 'ink-drift'
    });
})();
