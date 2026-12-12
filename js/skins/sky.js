// ====== skins/sky.js — 天空皮肤 ======
// 每个皮肤一个独立文件，自注册到 App.skins，方便后续扩展新皮肤
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'sky',
        name: '天空',
        access: { minTier: 'free' },
        flying: ['✈️', '🛩️', '🛫', '🚁'],
        motion: '',
        fighter: true
    });
})();
