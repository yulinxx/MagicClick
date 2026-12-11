// ====== skins/line-art.js — 线条几何皮肤 ======
// 方格纸底 + 细线条图形（三角形、菱形、立方体、圆柱……）。连线成形玩法的主场。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'line-art',
        name: '线条几何',
        flying: ['📐', '📏', '✏️'],
        motion: 'creature-walk'
    });
})();
