// ====== skins/desert.js — 沙漠皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'desert',
        name: '沙漠',
        access: { minTier: 'free' },
        flying: ['🐫', '🦎', '🦂', '🪨', '🌵'],
        motion: 'creature-walk',
        decor: { floor: { items: ['🌵', '🪨', '🌵'], motion: 'roll' } },
    });
})();
