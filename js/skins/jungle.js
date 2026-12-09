// ====== skins/jungle.js — 丛林探险皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'jungle',
        name: '丛林探险',
        access: { minTier: 'free' },
        flying: ['🦜', '🐵', '🦁', '🐘', '🦋'],
        motion: 'creature-hop',
        decor: { floor: { items: ['🌺', '🌿', '🌴'], motion: 'flutter' } },
    });
})();
