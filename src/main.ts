// ====== main.ts — Vite + TS + ES Module 启动入口 ======
import '../js/app';            // window.App + App.init
import '../js/game-actions.js';
import '../data.js';           // 种子 window.topicsByLanguage
import '../js/data-loader.js'; // window.DataLoader
import '../js/utils.js';
import '../js/layout.js';
import '../js/utils-game.js';
import '../js/events.js';
import '../js/access.js';
import '../js/settings-schema.js';
import '../js/config.js';
import '../js/content.js';
import '../js/state.js';
import '../js/ordered-round.js';
import '../js/flying-registry.js';
import '../js/screen-probe.js';
import '../js/progress.js';
import '../js/audio.js';
import '../js/effects.js';
import '../js/render.js';
import '../js/visuals.js';
import '../js/bubble-metrics.js';
import { createProximityAssist } from '../js/proximity-assist.mjs';
import '../js/spawn.js';
import '../js/levels.js';
import '../js/settings-ui.js';
import '../js/hints.js';
import '../js/rush-timer.js';
import '../js/teardown.js';
import '../js/trad-map.js';
import { createGameplayFacade } from './app/legacy/gameplay-facade';
import { createTopicSession } from './app/game/topic-session';
import { pickSkinForRound } from './app/game/skin-picker';
import { prepareRoundSetup, resolveTargetTotalFromConfig, minTargetTotalFromConfig } from './app/game/start-prep';
import { minTargetTotal, resolveTargetTotal, currentTargetTotal, calcStars } from './app/game/round-config';
import { createLevelSelection } from './app/game/level-selection';
import { runStartGame } from './app/game/game-flow';
import { computeRoundResult, buildEndScreenText } from './app/game/round-end';
import { runEndGame } from './app/game/end-flow';
import { computeRecentWindowSize, selectTargetFromPool, updateRecentTexts } from './app/game/target-pick';
import { pickNewTargetFlow } from './app/game/target-flow';
import { planTopicEntry, buildNextTopic, computeSelectionId } from './app/game/topic-plan';
import { resolveTopicItems } from './app/game/topic-items';
import { finalizeTopicEntry } from './app/game/topic-entry';
import { textFit, neatGrid, pickMatrixCount } from './app/game/static-layout-calc';
import { resolveSkinPolicy } from './app/game/spawn-policy';
import { shouldCountWrong } from './app/game/hit-helpers';
import { createLazyModules } from './app/lazy-modules';
import { createLocalServices, createOfflineProgressCache } from './adapters/local';
import { createHttpProgressAdapter } from './adapters/http-progress';
import '../js/modes.js';
import '../js/peek-shapes.js';
import '../js/peek.js';
import { createOrderInteractions } from '../js/order-interactions.mjs';
import '../js/static-layout.js';
import '../js/modes-static.js';
import { createUiScreens } from '../js/ui-screens.mjs';
import '../js/ui.js';
import '../js/fighter.js';
import '../js/game-fonts.js';
import '../js/hud.js';
import '../js/game.js';

function boot() {
    const App = (window as any).App;
    if (!App || typeof App.init !== 'function') { console.error('[main] App 未就绪'); return; }
    // 平台服务组合根：当前全部为本地空实现；接入后端/会员/广告时在此替换适配器。
    const services = createLocalServices();
    (window as any).MC_SERVICES = services;
    App.register('services', (exports: any) => Object.assign(exports, services));
    // 进度端口：配置 API base 时走服务端权威账本；否则仅用离线缓存（不可作为商业权益依据）。
    const apiBase = (window as any).__MC_API_BASE__ as string | undefined;
    const progressPort = apiBase
        ? createHttpProgressAdapter({
            baseUrl: apiBase,
            getToken: () => services.auth.currentSession()?.accessToken
        })
        : createOfflineProgressCache(services.storage);
    // App 的工厂契约是 factory(exports, App) 往传入对象填充方法，返回值会被忽略。
    // 新模块是「返回实例」的工厂，必须用 Object.assign 把实例方法并入 exports，
    // 否则 App.get 拿到空对象（曾导致 proximity.configure is not a function）。
    App.register('progressPort', (exports: any) => Object.assign(exports, progressPort));
    App.register('proximityAssist', (exports: any) => Object.assign(exports, createProximityAssist({
        config: App.get('config'),
        state: App.get('state'),
        utils: App.get('utils'),
        flyingRegistry: App.get('flyingRegistry')
    })));
    App.register('orderInteractions', (exports: any) => Object.assign(exports, createOrderInteractions({
        state: App.get('state'),
        utils: App.get('utils'),
        visuals: App.get('visuals')
    })));
    App.register('uiScreens', (exports: any) => Object.assign(exports, createUiScreens()));
    App.register('topicSession', (exports: any) => Object.assign(exports, createTopicSession()));
    App.register('skinPicker', (exports: any) => Object.assign(exports, { pickSkinForRound }));
    App.register('startPrep', (exports: any) => Object.assign(exports, { prepareRoundSetup, resolveTargetTotalFromConfig, minTargetTotalFromConfig }));
    App.register('roundConfig', (exports: any) => Object.assign(exports, { minTargetTotal, resolveTargetTotal, currentTargetTotal, calcStars }));
    App.register('levelSelection', (exports: any) => Object.assign(exports, createLevelSelection()));
    App.register('gameFlow', (exports: any) => Object.assign(exports, { runStartGame }));
    App.register('roundEndCalc', (exports: any) => Object.assign(exports, { computeRoundResult, buildEndScreenText }));
    App.register('endFlow', (exports: any) => Object.assign(exports, { runEndGame }));
    App.register('targetPick', (exports: any) => Object.assign(exports, { computeRecentWindowSize, selectTargetFromPool, updateRecentTexts }));
    App.register('targetFlow', (exports: any) => Object.assign(exports, { pickNewTarget: pickNewTargetFlow }));
    App.register('topicPlan', (exports: any) => Object.assign(exports, { planTopicEntry, buildNextTopic, computeSelectionId }));
    App.register('topicItems', (exports: any) => Object.assign(exports, { resolveTopicItems }));
    App.register('topicEntry', (exports: any) => Object.assign(exports, { finalizeTopicEntry }));
    App.register('staticLayoutCalc', (exports: any) => Object.assign(exports, { textFit, neatGrid, pickMatrixCount }));
    App.register('spawnPolicy', (exports: any) => Object.assign(exports, { resolveSkinPolicy }));
    App.register('hitHelpers', (exports: any) => Object.assign(exports, { shouldCountWrong }));
    // 皮肤 / 对话 / 数学拆成独立 chunk：空闲预取，进入对应玩法时由 ensure* 兜底。
    const lazyModules = createLazyModules();
    App.register('lazyModules', (exports: any) => Object.assign(exports, lazyModules));
    lazyModules.preloadIdle();
    // 状态持久化统一走端口：未来切换「本地缓存 + 服务端同步」只换 services.storage。
    App.get('state').configure({ storage: services.storage });
    // 组合根：显式注入 state 读取口与简繁表，领域核心不再从全局抓取依赖。
    (window as any).__gameplayCore = createGameplayFacade({
        getState: (key: string) => App.get('state')?.get?.(key),
        getTradMap: () => (window as any).TRAD_FULL
    });
    App.init().then(() => {}).catch((e: any) => console.error('[main] App.init 失败', e));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
