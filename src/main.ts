// ====== main.ts — Vite + TS + ES Module 启动入口 ======
import '../js/app';            // window.App + App.init
import '../js/game-actions.js';
import '../data.js';           // 种子 window.topicsByLanguage
import '../js/data-loader.js'; // window.DataLoader
import '../js/utils.js';
import '../js/layout.js';
import '../js/utils-game.js';
import '../js/events.js';
import '../js/skin-packages';
import '../js/access.js';
import '../js/settings-schema.js';
import '../js/config.js';
import '../js/content.js';
import '../js/state.js';
import '../js/ordered-round.js';
import '../js/screen-probe.js';
import '../js/progress.js';
import '../js/audio.js';
import '../js/effects.js';
import '../js/render.js';
import '../js/visuals.js';
import '../js/bubble-metrics.js';
import '../js/spawn.js';
import '../js/levels.js';
import '../js/settings-ui.js';
import '../js/hints.js';
import '../js/rush-timer.js';
import '../js/teardown.js';
import '../js/trad-map.js';
import './app/legacy/gameplay-facade';
import '../js/modes.js';
import '../js/dialogue.js';
import '../js/peek-shapes.js';
import '../js/peek.js';
import '../js/math-gen.js';
import '../js/math.js';
import '../js/static-layout.js';
import '../js/modes-static.js';
import '../js/ui.js';
import '../js/fighter.js';
import '../js/game-fonts.js';
import '../js/game.js';

function boot() {
    const App = (window as any).App;
    if (!App || typeof App.init !== 'function') { console.error('[main] App 未就绪'); return; }
    App.init().then(() => {}).catch((e: any) => console.error('[main] App.init 失败', e));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
