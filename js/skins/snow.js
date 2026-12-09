// ====== skins/snow.js — 雪地皮肤 ======
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'snow',
        name: '雪地',
        access: { minTier: 'free' },
        flying: ['⛄', '🐧', '🦌', '❄️', '🐻‍❄️'],
        motion: 'creature-hop'
    });
})();
