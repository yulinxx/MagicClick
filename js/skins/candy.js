// ====== skins/candy.js — 糖果皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'candy',
        name: '糖果',
        flying: ['🍬', '🍭', '🧁', '🍩', '🎀'],
        motion: 'creature-hop',
        floor: { items: ['🍭', '🍬', '🍩'], motion: 'bounce' }
    });
})();
