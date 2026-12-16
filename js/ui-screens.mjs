// @ts-check
// ====== ui-screens.mjs — UI 屏幕统一挂载契约 ======
// 每个屏幕只暴露 mount(el, props) / unmount()：
//   - 屏幕自己知道要绑哪些 DOM 节点和事件；
//   - 业务动作由 props 注入，屏幕不反向依赖 game / settingsUI；
//   - unmount 必须撤掉本屏幕注册过的监听器，便于换肤、热更新或未来 SPA 路由。
// 当前仍复用 index.html 的既有 id，不改变用户可见行为；模块不访问全局注册中心。
/** @typedef {{ mount: (el: Element, props: any) => (void | (() => void)) }} ScreenSpec */

/**
 * 创建屏幕注册表与六个内置屏幕定义；由组合根注册到兼容层供旧模块使用。
 */
export function createUiScreens() {
    const exports = /** @type {any} */ ({});

        /** @type {Map<string, ScreenSpec>} */
        const definitions = new Map();
        /** @type {Map<string, { el: Element, cleanup: () => void }>} */
        const mounted = new Map();

        /** 收集监听器，mount 返回的函数负责一次性撤销。 */
        function createBinder() {
            /** @type {Array<() => void>} */
            const cleanups = [];
            return {
                /**
                 * @param {Element | null} target
                 * @param {string} type
                 * @param {EventListener} handler
                 * @param {boolean | AddEventListenerOptions} [options]
                 */
                on(target, type, handler, options) {
                    if (!target) return;
                    target.addEventListener(type, handler, options);
                    cleanups.push(() => target.removeEventListener(type, handler, options));
                },
                /** @returns {() => void} */
                done() {
                    return () => {
                        cleanups.splice(0).forEach(fn => fn());
                    };
                }
            };
        }

        /**
         * 注册屏幕定义；同名重复注册会覆盖，便于未来按功能拆文件后逐个接入。
         * @param {string} name
         * @param {ScreenSpec} spec
         */
        exports.define = function (name, spec) {
            if (!name || !spec || typeof spec.mount !== 'function') return;
            definitions.set(name, spec);
        };

        /**
         * 挂载屏幕。重复挂载会先 unmount，避免事件重复绑定。
         * @param {string} name
         * @param {Element | null} el
         * @param {any} [props]
         */
        exports.mount = function (name, el, props) {
            if (!el) return;
            exports.unmount(name);
            const spec = definitions.get(name);
            if (!spec) return;
            const result = spec.mount(el, props || {});
            mounted.set(name, {
                el,
                cleanup: typeof result === 'function' ? result : () => {}
            });
        };

        /** @param {string} name */
        exports.unmount = function (name) {
            const current = mounted.get(name);
            if (!current) return;
            mounted.delete(name);
            current.cleanup();
        };

        exports.unmountAll = function () {
            Array.from(mounted.keys()).forEach(name => exports.unmount(name));
        };

        /** 按 index.html 的屏幕 id 一次性挂载全部屏幕。 */
        /** @param {any} props */
        exports.mountAll = function (props) {
            definitions.forEach((_spec, name) => {
                const el = document.getElementById(name);
                if (el) exports.mount(name, el, props);
            });
        };

        // ---------------------------------------------------------------
        // 内置屏幕定义：只做 DOM 事件 → props 回调的翻译，不持有业务状态。
        // ---------------------------------------------------------------

        exports.define('welcome-screen', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                b.on(el.querySelector('#btn-en'), 'click', () => props.selectLanguage?.('en'));
                b.on(el.querySelector('#btn-zh'), 'click', () => props.selectLanguage?.('zh'));
                b.on(el.querySelector('#btn-math'), 'click', () => props.selectLanguage?.('math'));
                b.on(el.querySelector('#btn-settings-from-welcome'), 'click', () => props.openSettings?.());
                return b.done();
            }
        });

        exports.define('language-menu', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                b.on(el.querySelector('#btn-home-menu'), 'click', () => props.goHome?.());
                b.on(el.querySelector('#btn-settings-from-menu'), 'click', () => props.openSettings?.());
                return b.done();
            }
        });

        exports.define('settings-panel', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                b.on(el.querySelector('#btn-close-settings'), 'click', () => props.closeSettings?.());
                return b.done();
            }
        });

        exports.define('game-screen', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                el.querySelectorAll('.btn[data-mode]').forEach(btn => {
                    b.on(btn, 'click', () => props.setMode?.(btn.getAttribute('data-mode')));
                });
                el.querySelectorAll('#pair-relation-switch .btn').forEach(btn => {
                    b.on(btn, 'click', () => props.setPairRelation?.(btn.getAttribute('data-pair-relation')));
                });
                return b.done();
            }
        });

        exports.define('pause-screen', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                b.on(el.querySelector('#btn-resume-game'), 'click', () => props.resume?.());
                b.on(el.querySelector('#btn-start-in-pause'), 'click', () => props.restart?.());
                b.on(el.querySelector('#btn-exit-game-2'), 'click', () => props.exit?.());
                return b.done();
            }
        });

        exports.define('end-screen', {
            /** @param {Element} el @param {any} props */
            mount(el, props) {
                const b = createBinder();
                b.on(el.querySelector('#btn-play-again'), 'click', () => props.playAgain?.());
                b.on(el.querySelector('#btn-back-menu'), 'click', () => props.backToMenu?.());
                b.on(el.querySelector('#btn-settings-from-end'), 'click', () => props.openSettings?.());
                return b.done();
            }
        });

    return exports;
}
