// ====== skins/origami.js — 折纸工坊皮肤 ======
// 纸纹底 + 折角纸卡 + 硬投影，飞行物是一张张折好的小纸片。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'origami',
        name: '折纸工坊',
        access: { minTier: 'free' },
        flying: ['📄', '🔷', '✂️'],
        motion: 'paper-glide'
    });
})();
