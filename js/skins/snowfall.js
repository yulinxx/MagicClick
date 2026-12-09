// ====== skins/snowfall.js — 落雪漂流主题 ======
// 与「雪地」不同：这个主题的玩法轨迹是从天上往下飘，
// 选项像雪花一样在画面中缓缓落下，左右带轻微摇摆。
(function () {
    'use strict';

    App.skins = App.skins || [];
    App.skins.push({
        id: 'snowfall',
        name: '❄️ 落雪漂流',
        access: { minTier: 'free' },
        flying: ['❄️', '⛄', '🦌', '🧣', '🎿'],
        motion: 'snow-drift',
        spawnPolicy: { flow: 'down' },
    });
})();
