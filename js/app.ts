// ====== app.ts — 根命名空间与启动入口（ES Module + TypeScript）======
declare global {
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
    'config', 'utils', 'events', 'content', 'state', 'progress',
    'audio', 'effects', 'render', 'visuals', 'spawn', 'ui', 'modes',
    'mathGen', 'math', 'game', 'fighter'
];

let _ready: Promise<any> | null = null;
App.init = function (): Promise<any> {
    if (_ready) return _ready;
    _ready = (async () => {
        if (window.DataLoader && typeof window.DataLoader.init === 'function') {
            try { await window.DataLoader.init(); } catch (e) { console.warn('[App] DataLoader.init 失败', e); }
        }
        LOAD_ORDER.forEach(name => App.get(name));
        const state = App.get('state');
        const ui = App.get('ui');
        const game = App.get('game');
        state.init();
        try { App.get('progress').init?.(); } catch (e) {}
        try { rebuildLevelsFromManifest(App.get('config')); } catch (e) { console.warn('[App] rebuildLevels', e); }
        ui.init();
        game.init();
        App.get('events').emit('app:ready');
    })();
    return _ready;
};
App.ready = function () { return _ready || App.init(); };

// App === window.App === globalThis.App；方法都挂在同一对象
if (typeof (App as any).skins === 'undefined') (App as any).skins = [];
const g: any = globalThis as any;
g.App = App; if (typeof window !== 'undefined') (window as any).App = App; g.App = App;

const MIN_TARGET_TOTAL = 20;

function scaledTargetTotal(base: number, level: number, vocabSize: number, minTotal: number = MIN_TARGET_TOTAL): number {
    const min = Number(minTotal) || MIN_TARGET_TOTAL;
    const b = Number(base) || min; const lv = Number(level) || 1; const cap = Number(vocabSize) || 10;
    const scaled = b + (lv - 1) * 2;
    return Math.max(min, b, Math.min(scaled, Math.max(b, cap)));
}

function rebuildLevelsFromManifest(config: any) {
    if (!config) return;
    const DL = window.DataLoader;
    if (!DL || typeof DL.listTopics !== 'function') return;
    const minTotal = Number(config.MIN_TARGET_TOTAL) || MIN_TARGET_TOTAL;
    const DEFAULTS = { mode: 'find', speedLevel: 3, skinId: 'default', soundPackId: 'classic', passRate: 0.9, targetTotal: minTotal };
    const baseDefaults: Record<string, any> = (config.LEVELS || []).reduce((acc: any, l: any) => {
        acc[l.categoryId] = acc[l.categoryId] || l; return acc;
    }, {});
    const out: any[] = [];
    for (const lang of ['zh', 'en']) {
        let topics: any[] = [];
        try { topics = DL.listTopics(lang) || []; } catch (e) { topics = []; }
        for (const t of topics) {
            const id = t.id || `${lang}-${t.key}`;
            const def = baseDefaults[id] || DEFAULTS;
            const levels = (t.levels && t.levels.length) ? t.levels : [{ level: 1 }];
            for (const lv of levels) {
                const n = (lv.level != null) ? lv.level : 1;
                const vocabSize = lv.count || def.vocabSize || 10;
                const baseTotal = def.targetTotal || DEFAULTS.targetTotal;
                const targetTotal = scaledTargetTotal(baseTotal, n, vocabSize, minTotal);
                out.push({
                    ...def,
                    levelId: `${id}-lv${n}`,
                    subjectId: def.subjectId || 'language',
                    categoryId: id,
                    difficulty: n,
                    manifestLevel: n,
                    levelName: lv.name || '',
                    vocabSize,
                    targetTotal,
                    passRate: def.passRate != null ? def.passRate : DEFAULTS.passRate,
                    speedLevel: def.speedLevel || DEFAULTS.speedLevel,
                    skinId: def.skinId || 'default',
                    soundPackId: def.soundPackId || 'classic',
                    mode: def.mode || 'find'
                });
            }
        }
    }
    if (out.length) config.LEVELS = out;
}

export {};

