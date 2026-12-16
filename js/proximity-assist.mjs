// @ts-check
// ====== proximity-assist.mjs — 飞行物临近减速（只改 playbackRate，不改几何/时长） ======
// 从 spawn.js 拆出的独立视图行为模块：spawn 负责生成与生命周期，本模块只负责
// 「指针压在哪个泡泡上就减速那一个」。平台依赖全部由构造参数注入，
// 不持有游戏流程引用；点击回调通过 configure 注入，避免反向依赖 game.js。
/** @typedef {(el: any) => boolean} ExpiredPredicate */
/**
 * @typedef {object} ProximityConfig
 * @property {() => ((el:any, item:any, text:string) => void) | null} [getClickHandler]
 * @property {ExpiredPredicate} [isExpired]
 */
/**
 * @typedef {object} ProximityDeps
 * @property {any} config
 * @property {any} state
 * @property {any} utils
 * @property {any} flyingRegistry
 * @property {(cb: FrameRequestCallback) => number} [requestAnimationFrame]
 * @property {(handle: number) => void} [cancelAnimationFrame]
 */

/**
 * 创建临近减速控制器；所有依赖由组合根显式注入，本模块不访问全局注册中心。
 * @param {ProximityDeps} deps
 */
export function createProximityAssist(deps) {
    const config = deps.config;
    const state = deps.state;
    const utils = deps.utils;
    const flyingRegistry = deps.flyingRegistry;
    const requestAnimationFrame = deps.requestAnimationFrame || globalThis.requestAnimationFrame;
    const cancelAnimationFrame = deps.cancelAnimationFrame || globalThis.cancelAnimationFrame;
    const exports = /** @type {any} */ ({});

        const PROX = config.PROXIMITY_ASSIST || {};
        // 悬停减速：播放速率 = PROX.minRate × 原速；只改 playbackRate，
        // 绝不改 animation-duration（带负 delay 的泡泡会跳到终点）。
        const PROX_HOVER_RATE = PROX.minRate || 0.3;
        const PROX_MEASURE_MS = PROX.measureIntervalMs || 50;
        // 悬停判定带滞回：进入时允许 hoverPad 的缓冲（光标压在泡泡边缘也算），
        // 捕获后要离开 leavePad 才释放，避免慢速泡泡刚挪出一点就脱锁、速度来回跳。
        const PROX_ENTER_PAD = PROX.hoverPad == null ? 10 : PROX.hoverPad;
        const PROX_LEAVE_PAD = Math.max(PROX_ENTER_PAD, PROX.leavePad == null ? 32 : PROX.leavePad);

        /** @type {any} */
        let _proxRaf = null;
        let _proxLastMeasure = 0;
        const _pointer = { x: 0, y: 0, active: false, touch: false };
        // 当前被光标悬停捕获的唯一泡泡。每帧按指针位置重算：
        // 指针压在哪个泡泡上就减速哪个；同一时刻最多只减速一个。
        /** @type {any} */
        let _proxLockedEl = null;

        /** @type {ExpiredPredicate} */
        let _isExpired = () => false;
        /** @type {ProximityConfig} */
        const _options = {};

        /**
         * 由 spawn 注入到期判定与点击回调；本模块不反向依赖 game / spawn。
         * @param {ProximityConfig} options
         */
        exports.configure = function (options) {
            if (!options) return;
            if (typeof options.isExpired === 'function') _isExpired = options.isExpired;
            if (typeof options.getClickHandler === 'function') _options.getClickHandler = options.getClickHandler;
        };

        /** @param {any} el */
        function isExpiredFlying(/** @type {any} */ el) {
            return _isExpired(el);
        }

        /** 释放当前锁定并立即把它的速率还原为基准值 */
        function releaseProximityLock() {
            const prev = _proxLockedEl;
            _proxLockedEl = null;
            if (!prev) return;
            prev._proxTarget = 1;
            prev._proxRate = 1;
            applyComposedRate(prev);
        }

        /** 飞行物可见矩形（拆字/反义词容器 0 尺寸时改用下方标签） */
        function visibleRect(/** @type {any} */ el) {
            let r = el.getBoundingClientRect();
            if (!r.width || !r.height) {
                const lb = el.querySelector('.flying-label');
                if (lb) r = lb.getBoundingClientRect();
            }
            return r;
        }

        /** 点是否落在泡泡可见矩形内（0 尺寸容器用下方标签的矩形）；pad 为外扩缓冲 */
        function pointInsideBubble(/** @type {any} */ el, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ pad) {
            const r = visibleRect(el);
            const p = pad || 0;
            return !!r && (r.width > 0 || r.height > 0)
                && x >= r.left - p && x <= r.right + p
                && y >= r.top - p && y <= r.bottom + p;
        }

        function isHoverableBubble(/** @type {any} */ el) {
            return !!el && el.isConnected
                && !el.classList.contains('already-clicked')
                && !isExpiredFlying(el);
        }

        /** 挑出指针下的唯一泡泡：先按精确矩形命中，没命中再退到 pad 外扩缓冲带；
         *  命中多个时优先当前正确 token（层级最高），其余按 DOM 顺序取最上层。
         *  只在逐帧判定里调用。 */
        function pickBubbleAt(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ pad) {
            const els = flyingRegistry.list() || [];
            const p = pad || 0;
            const passes = p > 0 ? 2 : 1;
            for (let pass = 0; pass < passes; pass++) {
                const grow = pass === 0 ? 0 : p;
                let fallback = null;
                for (let i = els.length - 1; i >= 0; i--) {
                    const el = els[i];
                    if (!isHoverableBubble(el)) continue;
                    if (!pointInsideBubble(el, x, y, grow)) continue;
                    if (el.dataset.isNeed === 'true') return el;
                    if (!fallback) fallback = el;
                }
                if (fallback) return fallback;
            }
            return null;
        }

        /** 当前泡泡是否正被光标捕获；回收逻辑据此避免在悬停时强制回卷。 */
        function isPointerLocked(/** @type {any} */ el) {
            return !!_pointer.active && el === _proxLockedEl;
        }
        exports.isPointerLocked = isPointerLocked;

        /** 旧飞行物自然退场时释放锁，避免下一批沿用悬停速率。 */
        exports.releaseFor = function (/** @type {any} */ el) {
            if (_proxLockedEl === el) _proxLockedEl = null;
        };

        /** 目标速率：只有被光标捕获的那一个泡泡会减速，其余恒为原速。 */
        function targetProximityRate(/** @type {any} */ el) {
            if (!isPointerLocked(el)) return 1;
            if (!isHoverableBubble(el)) return 1;
            return PROX_HOVER_RATE;
        }

        /**
         * 逐帧解析悬停锁：
         * 1) 指针直接压在某泡泡的悬停区（外扩 hoverPad）内 → 锁定它，切换即时；
         * 2) 否则若原锁定泡泡仍在释放区（外扩 leavePad）内 → 保持锁定，形成滞回；
         * 3) 都不满足 → 释放，泡泡恢复原速。
         */
        function resolveHoverLock() {
            if (!_pointer.active) return null;
            const x = _pointer.x;
            const y = _pointer.y;
            const direct = pickBubbleAt(x, y, PROX_ENTER_PAD);
            if (direct) return direct;
            const locked = _proxLockedEl;
            if (isHoverableBubble(locked) && pointInsideBubble(locked, x, y, PROX_LEAVE_PAD)) {
                return locked;
            }
            return null;
        }

        /** 组合基准速率（速度档）与临近减速因子，写入 Web Animations 的 playbackRate */
        function applyComposedRate(/** @type {any} */ el) {
            const base = el._baseRate || 1;
            const prox = el._proxRate == null ? 1 : el._proxRate;
            setAnimationRate(el, base * prox);
        }

        /**
         * 取元素自身的飞行动画。getAnimations() 里可能混入 opacity / transform 的
         * CSS 过渡，按下标取 [0] 会误把过渡当成飞行动画：减速写到了过渡上，
         * 泡泡本身仍按原速飞（悬停"失效"）。因此排除过渡，并取时长最长的那条。
         */
        function pickFlightAnimation(/** @type {any} */ el) {
            if (typeof el.getAnimations !== 'function') return null;
            const list = el.getAnimations() || [];
            let best = null;
            let bestDur = -1;
            for (let i = 0; i < list.length; i++) {
                const a = list[i];
                if (!a || a.transitionProperty) continue;
                let dur = 0;
                try {
                    const timing = a.effect && typeof a.effect.getComputedTiming === 'function'
                        ? a.effect.getComputedTiming() : null;
                    if (timing && typeof timing.duration === 'number' && isFinite(timing.duration)) {
                        dur = timing.duration;
                    }
                } catch (_) { dur = 0; }
                if (!best || dur > bestDur) {
                    best = a;
                    bestDur = dur;
                }
            }
            return best;
        }

        function setAnimationRate(/** @type {any} */ el, /** @type {number} */ rate) {
            if (typeof el.getAnimations !== 'function') return;   // 旧浏览器降级：不做临近减速
            let anim = el._flyAnimation;
            if (!anim || anim.playState === 'idle' || anim.transitionProperty) {
                anim = pickFlightAnimation(el);
                el._flyAnimation = anim;
            }
            if (!anim) return;
            if (anim.playbackRate !== rate) anim.playbackRate = rate;
        }

        /** 光标/触点位置更新（game.js 接线，桌面 mousemove，移动端 touchstart/touchmove）。
         *  这里只记录坐标，不做布局测量也不直接锁定泡泡：真正捕获交给逐帧的
         *  stepProximity 统一判定，避免高频 mousemove 反复切换锁定导致速度抖动。 */
        exports.updatePointer = function (/** @type {number} */ x, /** @type {number} */ y, /** @type {boolean} */ touch) {
            _pointer.x = x;
            _pointer.y = y;
            _pointer.active = true;
            _pointer.touch = !!touch;
        };

        /** 光标离开或手指抬起 — 立即释放捕获，恢复原速 */
        exports.clearPointer = function () {
            _pointer.active = false;
            releaseProximityLock();
        };

        /** 速度档变化：把在飞对象换算成新的基准速率，位置不跳变 */
        exports.applySpeedToFlying = function () {
            const newDur = config.SPEED_MAP[state.get('speedLevel')] || 10;
            (flyingRegistry.list() || []).forEach((/** @type {any} */ el) => {
                if (!el || !el.isConnected) return;
                const spawnDur = Number(el.dataset.spawnDuration);
                if (!spawnDur) return;
                // 速度档只调整整体基准，个体系数必须保留（否则改速度档 = 重新随机）
                el._baseRate = (spawnDur / newDur) * (el._speedFactor || 1);
                applyComposedRate(el);
            });
        };

        function startProximityLoop() {
            if (_proxRaf != null) return;
            _proxLastMeasure = 0;
            _proxRaf = requestAnimationFrame(stepProximity);
        }
        exports.start = startProximityLoop;

        function stopProximityLoop() {
            if (_proxRaf != null) {
                cancelAnimationFrame(_proxRaf);
                _proxRaf = null;
            }
            _pointer.active = false;
            releaseProximityLock();
        }
        exports.stop = stopProximityLoop;

        /** 恢复所有在飞对象为原速（暂停/结束/重开时调用） */
        function resetProximityRates() {
            _proxLockedEl = null;
            (flyingRegistry.list() || []).forEach((/** @type {any} */ el) => {
                if (!el || !el.isConnected) return;
                el._proxTarget = 1;
                el._proxRate = 1;
                applyComposedRate(el);
            });
        }
        exports.reset = resetProximityRates;

        /**
         * 逐帧写入 playbackRate；悬停判定与矩形测量按 measureIntervalMs 节流（20Hz），
         * 每帧只读取已确定的锁定状态，不在高频 mousemove 事件里做全量重排。
         */
        function stepProximity(/** @type {number} */ now) {
            _proxRaf = requestAnimationFrame(stepProximity);
            if (!state.get('gameActive') || state.get('paused')) return;
            const measure = now - _proxLastMeasure >= PROX_MEASURE_MS;
            if (measure) {
                _proxLastMeasure = now;
                const next = resolveHoverLock();
                if (next !== _proxLockedEl) {
                    _proxLockedEl = next;
                    if (next) next._hoverAssistUsed = true;
                }
            }

            const els = flyingRegistry.list() || [];
            for (let i = 0; i < els.length; i++) {
                const el = els[i];
                if (!isHoverableBubble(el)) continue;
                const target = targetProximityRate(el);
                // 不做缓动：捕获/释放时立即切换倍率，绝不触碰动画进度或布局位置。
                el._proxTarget = target;
                el._proxRate = target;
                applyComposedRate(el);
            }
        }

        /**
         * 点击容错：小朋友手指/鼠标精度有限，点在飞行物中心附近
         * （容错半径内）也算命中。直接点中飞行物本身走 flying.onclick
         * （stopPropagation），不会重复触发。
         */
        function bindProximityClick() {
            const stage = utils.$('stage');
            if (!stage || stage._proximityBound) return;
            stage._proximityBound = true;

            stage.addEventListener('click', (/** @type {any} */ e) => {
                if (state.get('fighterMode')) return;   // 战斗机模式由导弹碰撞检测处理（已有 ±12% 容差）
                if (!state.get('gameActive') || state.get('paused')) return;
                // 点在 UI 控件上不参与容错命中
                if (e.target.closest('#target-display, #target-box, button, .replay-btn, #skin-badge, .phrase-slot-panel, #phrase-slot-panel')) return;

                const TOLERANCE = 72;   // 容错半径（px）— 移动目标 + 儿童点击精度，宁大勿小
                /** @type {any} */
                let best = null;
                let bestD = Infinity;
                flyingRegistry.list().forEach((/** @type {any} */ el) => {
                    if (el.classList.contains('already-clicked') || isExpiredFlying(el)) return;
                    let r = el.getBoundingClientRect();
                    // 拆字/反义词模式的容器本身 0 尺寸，用下方标签的实际位置做命中判定
                    if (!r.width || !r.height) {
                        const lb = el.querySelector('.flying-label');
                        if (!lb) return;
                        r = lb.getBoundingClientRect();
                        if (!r.width || !r.height) return;
                    }
                    // 用"点到矩形边框的最短距离"做容错（而非到中心的距离）：
                    // 飞行物字号可放大一倍，按中心距会让大元素旁边 15px 处判定为未命中
                    const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
                    const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
                    const d = Math.hypot(dx, dy);
                    if (d < bestD) { bestD = d; best = el; }
                });

                if (best && bestD <= TOLERANCE) {
                    // 这次点击会被"容错命中"转成答题点击；不要再叠加空白烟花。
                    e._mcSkipBlankSparks = true;
                    const item = best._itemData || { text: best.dataset.itemText, emoji: '' };
                    _options.getClickHandler?.()?.(best, item, best.dataset.itemText);
                }
            });
        }
        exports.bindClick = bindProximityClick;

    return exports;
}
