// ====== skins/pixel.js — 像素游戏皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'pixel',
        name: '像素游戏',
        access: { minTier: 'free' },
        flying: ['👾', '🎮', '🕹️', '👻', '💎'],
        motion: 'creature-hop'
    });
})();
