// ====== skins/fireworks.js — 烟花皮肤 ======
// 夜空主题：文字从小绽放变大，伴随烟花粒子。竖屏下泡泡从屏幕底部升起（由 spawn.js 的纵向流程处理）。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'fireworks',
        name: '烟花',
        access: { minTier: 'free' },
        flying: ['🎆', '🎇', '✨', '🌟', '💫'],
        motion: 'firework-bloom'   // CSS：文字由小到大 + 烟花绽放粒子
    });
})();
