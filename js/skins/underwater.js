// ====== skins/underwater.js — 深海探险皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'underwater',
        name: '深海探险',
        access: { minTier: 'free' },
        flying: ['🐠', '🐙', '🐢', '🦀', '🐬'],
        motion: 'creature-swim'
    });
})();
