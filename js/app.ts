// ====== app.ts — 根命名空间与启动入口（ES Module + TypeScript）======
declare global {
    // 运行时注册中心由 js/app.ts 挂到全局；供启用 @ts-check 的旧式脚本引用。
    // eslint-disable-next-line no-var
    var App: any;
    interface Window {
        App: any;
        DataLoader: any;
        topicsByLanguage: any;
        TRAD_FULL: any;
        progress: any;
        [k: string]: any;
    }
}

const w: any = (globalThis as any);
w.App = w.App || {}; (window as any).App = w.App; (globalThis as any).App = w.App;
const App: any = w.App;
w.App = App; (window as any).App = App; (globalThis as any).App = App;

const modules: Record<string, any> = {};
const moduleFactories: Record<string, any> = {};

App.register = function (name: string, factory: any) { moduleFactories[name] = factory; };
App.get = function (name: string) {
    if (!modules[name] && moduleFactories[name]) { modules[name] = {}; moduleFactories[name](modules[name], App); }
    return modules[name];
};

const LOAD_ORDER = [
    'services', 'gameActions', 'settingsSchema', 'config', 'utils', 'events', 'content', 'state', 'flyingRegistry', 'screenProbe', 'access', 'progress',
    'audio', 'effects', 'render', 'visuals', 'bubbleMetrics', 'orderedRound', 'proximityAssist', 'spawn',
    'levels', 'settingsUI', 'hints', 'rushTimer', 'teardown', 'uiScreens', 'ui', 'lazyModules', 'modes', 'staticModes', 'peek',
    'orderInteractions',
    'hud', 'game', 'fighter'
];

let _ready: Promise<any> | null = null;
App.init = function (): Promise<any> {
    if (_ready) return _ready;
    _ready = (async () => {
        // 内容仓库是 DataLoader 的唯一入口：manifest 初始化由它负责
        try { await App.get('content').repository.init(); } catch (e) { console.warn('[App] manifest 初始化失败', e); }
        LOAD_ORDER.forEach(name => App.get(name));
        const state = App.get('state');
        const ui = App.get('ui');
        const game = App.get('game');
        state.init();
        try { App.get('progress').init?.(); } catch (e) {}
        try { App.get('levels').rebuildFromManifest(App.get('config')); } catch (e) { console.warn('[App] rebuildLevels', e); }
        ui.init();
        game.init();
        const events = App.get('events');
        events.emit(events.EVENTS.APP_READY);
    })();
    return _ready;
};
App.ready = function () { return _ready || App.init(); };

// App === window.App === globalThis.App；方法都挂在同一对象
if (typeof (App as any).skins === 'undefined') (App as any).skins = [];
const g: any = globalThis as any;
g.App = App; if (typeof window !== 'undefined') (window as any).App = App; g.App = App;

export {};

