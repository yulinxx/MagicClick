(function () {
    'use strict';

    App.register('gameActions', function (exports) {
        const actions = Object.create(null);

        /** 由游戏组合根注册流程动作，底层模块只依赖稳定的调用契约。 */
        exports.register = function (name, handler) {
            if (typeof name !== 'string' || typeof handler !== 'function') {
                throw new TypeError('Game action name and handler are required');
            }
            actions[name] = handler;
        };

        exports.run = function (name, ...args) {
            const handler = actions[name];
            if (typeof handler !== 'function') return undefined;
            return handler(...args);
        };

        exports.has = function (name) {
            return typeof actions[name] === 'function';
        };
    });
})();
