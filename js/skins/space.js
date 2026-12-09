// ====== skins/space.js — 太空皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'space',
        name: '太空',
        access: { minTier: 'free' },
        flying: ['🚀', '🛸', '🪐', '🌙', '⭐'],
        motion: 'creature-fly'
    });
})();
