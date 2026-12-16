// @ts-check
// ====== flying-registry.js — 在飞 DOM 元素注册表 ======
// 飞行物元素是视图层资源，不再塞进全局 state（state 只保存可序列化的数据）。
// spawn 负责增删，screenProbe / fighter / game / math 通过只读列表查询。
(function () {
    'use strict';

    App.register('flyingRegistry', /** @param {any} exports */ function (exports) {
        /** @type {any[]} */
        let elements = [];

        /** 当前在飞元素列表（活引用；调用方只读遍历，修改请走 add/remove/clear/keep）。 */
        exports.list = function () { return elements; };

        /** 遍历用快照：避免回调里增删导致跳项。 */
        exports.snapshot = function () { return elements.slice(); };

        /** @param {any} el */
        exports.add = function (el) {
            if (el) elements.push(el);
        };

        /** @param {any} el */
        exports.remove = function (el) {
            const idx = elements.indexOf(el);
            if (idx >= 0) elements.splice(idx, 1);
            return idx >= 0;
        };

        /** @param {any} el */
        exports.has = function (el) { return elements.indexOf(el) >= 0; };

        exports.clear = function () { elements = []; };

        /** 只保留满足条件的元素（原地过滤）。 @param {(el: any) => boolean} predicate */
        exports.keep = function (predicate) {
            elements = elements.filter(predicate);
        };
    });
})();
