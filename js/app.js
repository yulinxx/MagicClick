// ====== app.js — 根命名空间与启动入口 ======
(function () {
    'use strict';

    // 单一全局命名空间，所有模块挂载于此
    window.App = window.App || {};

    /**
     * 模块注册器：确保模块按依赖顺序初始化
     * 用法：App.register('模块名', function(exports, App) { exports.publicAPI = ...; });
     */
    const modules = {};
    const moduleFactories = {};

    App.register = function (name, factory) {
        moduleFactories[name] = factory;
    };

    App.get = function (name) {
        if (!modules[name] && moduleFactories[name]) {
            modules[name] = {};
            moduleFactories[name](modules[name], App);
        }
        return modules[name];
    };

    // 模块加载顺序（依赖图）
    const LOAD_ORDER = [
        'config',
        'utils',
        'events',
        'content',   // v2.0/P0 内容注册表
        'state',
        'progress',  // v2.0/P1 关卡进度
        'audio',
        'effects',
        'render',
        'visuals',   // 飞行物载体渲染入口（spawn 依赖）
        'spawn',
        'ui',
        'modes',
        'game',
        'fighter'
    ];

    /**
     * 启动整个应用
     */
    App.init = function () {
        // 注册 DOMContentLoaded 之前的全局 fallback（为了兼容旧 HTML 的 onclick）
        // 这些会在各模块 init() 中被覆盖
        LOAD_ORDER.forEach(name => App.get(name));

        const state = App.get('state');
        const ui = App.get('ui');
        const game = App.get('game');

        state.init();
        // v2.0/P1：进度模块初始化（本地持久化）
        try { App.get('progress').init?.(); } catch (e) {}
        ui.init();
        game.init();

        const events = App.get('events');
        events.emit('app:ready');
    };

    // DOMContentLoaded 启动
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', App.init);
    } else {
        App.init();
    }

})();
