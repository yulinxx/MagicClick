// @ts-check
// ====== order-interactions.mjs — 静态拼句的指针交互控制器 ======
// 从 static-layout.js 拆出：布局/渲染/判定仍留在 static-layout，
// 本模块只负责「选中 / 拖拽 / 吸附 / 放回 / 计数与错误态」这些视图交互。
// 判定通过 configure 注入的 checkOrder 回调完成，交互层不知道题目答案；
// 平台依赖由构造参数注入，模块不访问全局注册中心。
/**
 * @typedef {object} InteractionDeps
 * @property {any} state
 * @property {any} utils
 * @property {any} visuals
 * @property {(cb: FrameRequestCallback) => number} [requestAnimationFrame]
 */
/**
 * @typedef {object} InteractionContext
 * @property {any[]} slots
 * @property {Map<any, any>} slotToken
 * @property {any} tokenLayer
 * @property {any} [counter]
 * @property {any[]} expectedTexts
 * @property {any} [data]
 * @property {number} [lineIdx]
 * @property {boolean} [completed]
 * @property {boolean} [lineDone]
 * @property {boolean} [tap]
 * @property {number} [index]
 * @property {any} [selected]
 * @property {boolean} [wrongChecked]
 */
/**
 * @typedef {object} InteractionOptions
 * @property {() => InteractionContext | null} getOrderCtx
 * @property {() => boolean} isBusy
 * @property {(ctx: InteractionContext) => void} checkOrder
 * @property {number} dragThreshold
 */

/**
 * 创建静态拼句交互控制器。
 * @param {InteractionDeps} deps
 */
export function createOrderInteractions(deps) {
    const state = deps.state;
    const utils = deps.utils;
    const visuals = deps.visuals;
    const requestAnimationFrame = deps.requestAnimationFrame || globalThis.requestAnimationFrame;
    const exports = /** @type {any} */ ({});

        /** @type {InteractionOptions} */
        const _options = {
            getOrderCtx: () => null,
            isBusy: () => true,
            checkOrder: () => {},
            dragThreshold: 6
        };
        /** @type {any} */
        let _drag = null;

        /**
         * 由 static-layout 注入运行时边界；本模块不反向依赖渲染模块。
         * @param {InteractionOptions} options
         */
        exports.configure = function (options) {
            if (!options) return;
            if (typeof options.getOrderCtx === 'function') _options.getOrderCtx = options.getOrderCtx;
            if (typeof options.isBusy === 'function') _options.isBusy = options.isBusy;
            if (typeof options.checkOrder === 'function') _options.checkOrder = options.checkOrder;
            if (typeof options.dragThreshold === 'number') _options.dragThreshold = options.dragThreshold;
        };

        /** 拖拽被外部清场（换题 / 停止）时解除全局监听，避免 pointerup 丢失后卡住。 */
        exports.cancelDrag = function () {
            if (!_drag) return;
            try { window.removeEventListener('pointermove', onTokenMove); } catch (err) {}
            try { window.removeEventListener('pointerup', onTokenUp); } catch (err) {}
            try { window.removeEventListener('pointercancel', onTokenUp); } catch (err) {}
            _drag = null;
        };

        /** ---------------- 点按式替代操作 ---------------- */

        function selectToken(/** @type {any} */ token, /** @type {InteractionContext} */ ctx) {
            if (ctx.completed || ctx.lineDone) return;
            if (ctx.selected && ctx.selected !== token) ctx.selected.classList.remove('selected');
            if (ctx.selected === token) {
                token.classList.remove('selected');
                ctx.selected = null;
                return;
            }
            ctx.selected = token;
            token.classList.add('selected');
        }
        exports.selectToken = selectToken;

        function onSlotClick(/** @type {any} */ slot) {
            const ctx = _options.getOrderCtx();
            if (!ctx || ctx.completed || ctx.lineDone || _options.isBusy()) return;
            if (ctx.selected) {
                placeToken(ctx.selected, slot, ctx);
                return;
            }
            // 没有选中 token 时，点已填槽位 = 把 token 取回散落区
            const token = ctx.slotToken.get(slot);
            if (token) removeTokenFromSlot(token, ctx);
        }
        exports.onSlotClick = onSlotClick;

        function onLayerClick(/** @type {any} */ e) {
            const ctx = _options.getOrderCtx();
            if (!ctx || ctx.completed || ctx.lineDone) return;
            if (e.target.closest && (e.target.closest('.static-token') || e.target.closest('.static-slot'))) return;
            if (ctx.selected) {
                ctx.selected.classList.remove('selected');
                ctx.selected = null;
            }
        }
        exports.onLayerClick = onLayerClick;

        /** ---------------- 拖拽（Pointer Events，兼容鼠标 / 触屏 / 触控笔） ---------------- */

        /** 吸附：返回指针最近的槽位（按矩形边界距离），半径至少 56px 或 1.2 倍槽宽 */
        function findSnapSlot(/** @type {number} */ x, /** @type {number} */ y, /** @type {InteractionContext} */ ctx) {
            let best = null;
            let bestDist = Infinity;
            let bestW = 0;
            ctx.slots.forEach((/** @type {any} */ slot) => {
                const r = slot.getBoundingClientRect();
                const dx = Math.max(r.left - x, 0, x - r.right);
                const dy = Math.max(r.top - y, 0, y - r.bottom);
                const dist = Math.hypot(dx, dy);
                if (dist < bestDist) {
                    bestDist = dist;
                    best = slot;
                    bestW = r.width;
                }
            });
            if (!best) return null;
            const radius = Math.max(56, bestW * 1.2);
            return bestDist <= radius ? best : null;
        }

        function setSnapHighlight(/** @type {InteractionContext} */ ctx, /** @type {any} */ slot) {
            ctx.slots.forEach((/** @type {any} */ s) => s.classList.toggle('snap-target', s === slot));
        }

        function clearSnapHighlight(/** @type {InteractionContext} */ ctx) {
            if (!ctx) return;
            ctx.slots.forEach((/** @type {any} */ s) => s.classList.remove('snap-target'));
        }

        function startTokenDrag(/** @type {any} */ e, /** @type {any} */ token, /** @type {InteractionContext} */ ctx) {
            if (_options.getOrderCtx() !== ctx || ctx.completed || ctx.lineDone || _options.isBusy()) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();

            const rect = token.getBoundingClientRect();
            _drag = {
                token,
                ctx,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                offX: e.clientX - rect.left,
                offY: e.clientY - rect.top,
                width: rect.width,
                height: rect.height,
                moved: false,
                snapSlot: null
            };
            try { token.setPointerCapture(e.pointerId); } catch (err) {}
            // 挂在 window 上：即使 pointer capture 失败或被 DOM 移动打断，up 也不会丢
            window.addEventListener('pointermove', onTokenMove, { passive: false });
            window.addEventListener('pointerup', onTokenUp);
            window.addEventListener('pointercancel', onTokenUp);
        }
        exports.startTokenDrag = startTokenDrag;

        function onTokenMove(/** @type {any} */ e) {
            const d = _drag;
            if (!d || e.pointerId !== d.pointerId) return;
            const dx = e.clientX - d.startX;
            const dy = e.clientY - d.startY;
            if (!d.moved && Math.hypot(dx, dy) < _options.dragThreshold) return;

            if (!d.moved) {
                d.moved = true;
                if (d.token._slotEl) removeTokenFromSlot(d.token, d.ctx);
                d.token.classList.add('dragging');
                d.token.classList.remove('selected');
                d.token.style.width = d.width + 'px';
                d.token.style.height = d.height + 'px';
                d.token.style.pointerEvents = 'none';
            }
            if (e.cancelable) e.preventDefault();
            // token 以中心定位（CSS translate(-50%,-50%)），拖拽时保持手指相对位置
            d.token.style.position = 'fixed';
            d.token.style.left = (e.clientX - d.offX + d.width / 2) + 'px';
            d.token.style.top = (e.clientY - d.offY + d.height / 2) + 'px';

            // 拖动时的预反馈：高亮当前松手会吸附的槽位
            d.snapSlot = findSnapSlot(e.clientX, e.clientY, d.ctx);
            setSnapHighlight(d.ctx, d.snapSlot);
        }

        function onTokenUp(/** @type {any} */ e) {
            const d = _drag;
            if (!d || e.pointerId !== d.pointerId) return;
            _drag = null;
            window.removeEventListener('pointermove', onTokenMove);
            window.removeEventListener('pointerup', onTokenUp);
            window.removeEventListener('pointercancel', onTokenUp);
            try { d.token.releasePointerCapture(e.pointerId); } catch (err) {}
            clearSnapHighlight(d.ctx);

            if (!d.token.isConnected) return;

            if (!d.moved) {
                // 点按：从槽位取出并选中，或直接切换选中
                if (d.token._slotEl) removeTokenFromSlot(d.token, d.ctx);
                selectToken(d.token, d.ctx);
                return;
            }

            // 吸附判定优先于严格包含：指针在槽位边缘附近也能放入
            const snapped = findSnapSlot(e.clientX, e.clientY, d.ctx);
            if (snapped) {
                placeToken(d.token, snapped, d.ctx);
                return;
            }

            // 未落到任何槽位：回到散落区的原位，绝不留在面板背景下面
            returnTokenHome(d.token, d.ctx);
        }

        function returnTokenHome(/** @type {any} */ token, /** @type {InteractionContext} */ ctx) {
            token.classList.remove('dragging', 'in-slot');
            token.style.position = '';
            token.style.pointerEvents = '';
            token.style.width = '';
            token.style.height = '';
            const home = token._home || { left: 60, top: 200 };
            token.style.left = home.left + 'px';
            token.style.top = home.top + 'px';
            token._slotEl = null;
            if (token.parentNode !== ctx.tokenLayer) ctx.tokenLayer.appendChild(token);
        }

        /** ---------------- 槽位 / 视图状态 ---------------- */

        function placeToken(/** @type {any} */ token, /** @type {any} */ slot, /** @type {InteractionContext} */ ctx) {
            if (!ctx || ctx.completed || ctx.lineDone) return;
            const existing = ctx.slotToken.get(slot);
            if (existing && existing !== token) removeTokenFromSlot(existing, ctx);
            if (token._slotEl && token._slotEl !== slot) removeTokenFromSlot(token, ctx);

            slot.appendChild(token);
            token.classList.add('in-slot');
            token.classList.remove('selected', 'dragging');
            token.style.position = '';
            token.style.left = '';
            token.style.top = '';
            token.style.width = '';
            token.style.height = '';
            token.style.pointerEvents = '';
            token._slotEl = slot;

            if (state.get('language') === 'en') {
                const label = token.querySelector('.token-text');
                if (label && visuals && typeof visuals.fitTextToWidth === 'function') {
                    label.style.setProperty('--slot-word-fit', '1');
                    if (label.classList) label.classList.remove('slot-word-wrap');
                    requestAnimationFrame(() => {
                        if (!token.isConnected || token._slotEl !== slot) return;
                        // token 自己的 max-width / 槽位宽度取较小者，避免按"槽位宽"误判为已放下。
                        const avail = Math.max(24, label.clientWidth || slot.clientWidth - 10);
                        visuals.fitTextToWidth(label, avail, {
                            property: '--slot-word-fit', target: label,
                            wrapOnOverflow: true, wrapClass: 'slot-word-wrap'
                        });
                    });
                }
            }

            ctx.slotToken.set(slot, token);
            slot.classList.add('filled');
            const order = slot.querySelector('.slot-order');
            if (order) order.style.display = 'none';
            if (ctx.selected === token) ctx.selected = null;

            updateCounter(ctx);
            clearWrong(ctx);
            _options.checkOrder(ctx);
        }
        exports.placeToken = placeToken;

        function removeTokenFromSlot(/** @type {any} */ token, /** @type {InteractionContext} */ ctx) {
            const slot = token._slotEl;
            if (!slot || !ctx || ctx.lineDone) return;
            ctx.slotToken.delete(slot);
            slot.classList.remove('filled', 'wrong');
            const order = slot.querySelector('.slot-order');
            if (order) order.style.display = '';
            token.classList.remove('in-slot');
            token._slotEl = null;
            const label = token.querySelector('.token-text');
            if (label && label.classList) {
                label.classList.remove('slot-word-wrap');
                label.style.removeProperty('--slot-word-fit');
            }

            const home = token._home || { left: 60, top: 200 };
            token.style.position = '';
            token.style.left = home.left + 'px';
            token.style.top = home.top + 'px';
            ctx.tokenLayer.appendChild(token);

            updateCounter(ctx);
            clearWrong(ctx);
        }
        exports.removeTokenFromSlot = removeTokenFromSlot;

        function updateCounter(/** @type {InteractionContext} */ ctx) {
            if (!ctx || !ctx.counter) return;
            let filled = 0;
            if (ctx.tap) filled = ctx.index || 0;
            else ctx.slots.forEach((/** @type {any} */ s) => { if (ctx.slotToken.has(s)) filled++; });
            if (ctx.lineDone) filled = ctx.expectedTexts.length;
            const base = filled + '/' + ctx.expectedTexts.length;
            const d = ctx.data;
            if (d && d.isPoem) {
                const no = Math.min(d.lineIdx + 1, d.lines.length);
                ctx.counter.textContent = '第' + no + '/' + d.lines.length + '句 · ' + base;
            } else {
                ctx.counter.textContent = base;
            }
        }
        exports.updateCounter = updateCounter;

        function clearWrong(/** @type {InteractionContext} */ ctx) {
            if (!ctx) return;
            ctx.wrongChecked = false;
            ctx.slots.forEach((/** @type {any} */ s) => s.classList.remove('wrong'));
        }
        exports.clearWrong = clearWrong;

    return exports;
}
