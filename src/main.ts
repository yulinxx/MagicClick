// ====== main.ts — Vite + TS + ES Module 启动入口 ======
import '../js/app';            // window.App + App.init
import '../data.js';           // 种子 window.topicsByLanguage
import '../js/data-loader.js'; // window.DataLoader
import '../js/utils.js';
import '../js/layout.js';
import '../js/utils-game.js';
import '../js/events.js';
import '../js/skins/sky.js';
import '../js/skins/ocean.js';
import '../js/skins/forest.js';
import '../js/skins/gloom-forest.js';
import '../js/skins/whack-mole.js';
import '../js/skins/space.js';
import '../js/skins/candy.js';
import '../js/skins/desert.js';
import '../js/skins/snow.js';
import '../js/skins/snowfall.js';
import '../js/skins/fireworks.js';
import '../js/skins/magic.js';
import '../js/skins/pixel.js';
import '../js/skins/underwater.js';
import '../js/skins/jungle.js';
import '../js/skins/ink.js';
import '../js/skins/neon.js';
import '../js/skins/origami.js';
import '../js/settings-schema.js';
import '../js/config.js';
import '../js/content.js';
import '../js/state.js';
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
import '../js/modes.js';
import '../js/dialogue.js';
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
