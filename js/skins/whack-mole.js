// ====== skins/whack-mole.js — 打地鼠皮肤 ======
// 动物从土洞里随机弹出 / 落回；出现间隔与每只动物的快慢都随机。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'whack-mole',
        name: '打地鼠',
        access: { minTier: 'free' },
        flying: ['🐹', '🐭', '🐿️', '🦔', '🐰', '🐻', '🐼', '🦊', '🐶', '🐱'],
        motion: 'whack-mole-pop',
        spawnPolicy: { whackMole: true, randomTiming: true },
        decor: { holes: true }
    });
})();
