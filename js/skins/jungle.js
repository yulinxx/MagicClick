// ====== skins/jungle.js — 丛林探险皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'jungle',
        name: '丛林探险',
        flying: ['🦜', '🐵', '🦁', '🐘', '🦋'],
        motion: 'creature-hop',
        floor: { items: ['🌺', '🌿', '🌴'], motion: 'flutter' }
    });
})();
