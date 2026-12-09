// ====== skins/gloom-forest.js — 幽暗森林皮肤 ======
// 黑白灰森林 + 乱七八糟的文字框：随机形状、随机落点、四面八方离场。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'gloom-forest',
        name: '幽暗森林',
        access: { minTier: 'free' },
        // 载体图标仍然会被皮肤 CSS 去色；森林里的东西只剩黑白灰。
        flying: ['🌲', '🌳', '🦉', '🦴', '🍂', '🕯️', '🌑', '🌕'],
        motion: 'scatter-free',
        spawnPolicy: { scatter: true },
    });
})();
