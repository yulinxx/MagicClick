// ====== skins/forest.js — 森林皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'forest',
        name: '森林',
        access: { minTier: 'free' },
        flying: ['🐰', '🐻', '🦊', '🐿️', '🦌', '🐢'],
        motion: 'creature-hop',
        decor: { floor: { items: ['🍄', '🌿', '🌾', '🍂'], motion: 'sway' } },
    });
})();
