// ====== skins/forest.js — 森林皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'forest',
        name: '森林',
        flying: ['🐰', '🐻', '🦊', '🐿️', '🦌', '🐢'],
        motion: 'creature-hop',
        floor: { items: ['🍄', '🌿', '🌾', '🍂'], motion: 'sway' }
    });
})();
