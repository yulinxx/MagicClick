// ====== skins/candy.js — 糖果皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'candy',
        name: '糖果',
        access: { minTier: 'free' },
        flying: ['🍬', '🍭', '🧁', '🍩', '🎀'],
        motion: 'creature-hop',
        decor: { floor: { items: ['🍭', '🍬', '🍩'], motion: 'bounce' } },
    });
})();
