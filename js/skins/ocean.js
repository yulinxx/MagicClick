// ====== skins/ocean.js — 海洋皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'ocean',
        name: '海洋',
        flying: ['🚢', '⛵', '🛳️', '🐟', '🐬'],
        motion: 'creature-swim',
        floor: { items: ['🫧', '🐚', '🫧', '🪸'], motion: 'rise' }
    });
})();
