// ====== skins/magic.js — 魔法学院皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'magic',
        name: '魔法学院',
        access: { minTier: 'free' },
        flying: ['🪄', '✨', '🔮', '🌟', '🧙'],
        motion: 'magic-glide'
    });
})();
