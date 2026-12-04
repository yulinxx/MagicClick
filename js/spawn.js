// ====== spawn.js — 持续飞行物生成引擎 ======
(function () {
    'use strict';

    App.register('spawn', function (exports, App) {
        const utils = App.get('utils');
        const config = App.get('config');
        const state = App.get('state');
        const game = App.get('game');   // 通过 facade 访问（避免循环依赖）
        const modes = App.get('modes');

        let _spawnTimer = null;
        let tickSpawn = null;
        let _lastSpawnY = [];
        // 动态拼句的成批补发：延迟随机 + 同一时刻只排一批
        let _batchTimer = null;
        let _batchPending = false;
        // 错开发射队列：开局铺底 / 成批补发都通过这里逐个投放，
        // 保证同一时刻最多只有一个泡泡出生，避免多个大字卡叠在一起互相遮挡。
        let _staggerTimers = [];
        // 队列中尚未出生的泡泡数（含立即发射的那一个）。持续生成的 tick 据此让路，
        // 保证错开队列执行期间不会被持续 tick 插进来叠出泡泡。
        let _emitPending = 0;

        /**
         * 是否纵向飞行（手机竖屏）：泡泡从屏幕底部升起、自下而上穿过。
         * 判定依据实际视口比例而非 UA——手机横屏、平板竖屏都按真实宽高决定，
         * 桌面窄窗（宽度大但高度更大）同样会得到纵向，视觉上依旧合理。
         * 400px 下限避免极端矮窗（如 320×200）把可用高度压到没有轨道。
         */
        function isVerticalFlow() {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            return vh > vw && vh >= 400;
        }

        /** 相邻两个泡泡的出生间隔（毫秒）。大字卡模式留更宽间隔，横向拉开更明显 */
        function staggerGapMs() {
            const modeId = state.get('currentMode');
            const bigCard = (modeId === 'build' || modeId === 'match' || modeId === 'math');
            return bigCard ? 480 : 300;
        }

        /**
         * 把若干「发射一个泡泡」的动作排成错开队列：第 0 个立即执行，其余按间隔依次投放。
         * 每个动作执行前都复核游戏状态，避免暂停/换关后仍往旧舞台塞泡泡。
         * @param {Array<function():void>} emitters
         */
        function emitStaggered(emitters) {
            if (!emitters || !emitters.length) return;
            const gap = staggerGapMs();
            _emitPending += emitters.length;
            emitters.forEach((emit, i) => {
                const fire = () => {
                    _emitPending = Math.max(0, _emitPending - 1);
                    emit();
                };
                if (i === 0) {
                    if (state.get('gameActive') && !state.get('paused')) fire();
                    else _emitPending = Math.max(0, _emitPending - 1);
                    return;
                }
                const timer = setTimeout(() => {
                    const idx = _staggerTimers.indexOf(timer);
                    if (idx >= 0) _staggerTimers.splice(idx, 1);
                    if (!state.get('gameActive') || state.get('paused') || !tickSpawn) {
                        _emitPending = Math.max(0, _emitPending - 1);
                        return;
                    }
                    fire();
                }, i * gap);
                _staggerTimers.push(timer);
            });
        }

        /** 清空尚未执行的错开发射（停止生成 / 换关时调用） */
        function clearStaggerQueue() {
            _staggerTimers.forEach(t => clearTimeout(t));
            _staggerTimers = [];
            _emitPending = 0;
        }

        const PROX = config.PROXIMITY_ASSIST || {};
        const PROX_RADIUS = PROX.radiusPx || 120;
        const PROX_TOUCH_RADIUS = PROX.touchRadiusPx || 190;
        const PROX_MIN_RATE = PROX.minRate || 0.35;
        const PROX_MEASURE_MS = PROX.measureIntervalMs || 50;
        const PROX_EASE_TAU = PROX.easeTauMs || 140;

        // 每个泡泡的独立基准速度系数（区间内均匀分布，max/min 严格 ≤ 1.3）
        const SPEED = config.BUBBLE_SPEED || { min: 0.8771, max: 1.1402 };

        let _proxRaf = null;
        let _proxLastMeasure = 0;
        let _proxLastFrame = 0;
        const _pointer = { x: 0, y: 0, active: false, touch: false };

        // 泡泡文字统一倍率：优先 x2，空间不足时按固定档位降档（静态布局复用同一份档位表）
        const BUBBLE_TEXT_TIERS = [2, 1.8, 1.6, 1.4];
        const MIN_TOUCH_TARGET = 44;
        exports.BUBBLE_TEXT_TIERS = BUBBLE_TEXT_TIERS;
        exports.MIN_TOUCH_TARGET = MIN_TOUCH_TARGET;

        /** 动态模式按视口选档：横屏矮视口最容易压字，优先降档；其余保持 x2 */
        exports.dynamicBubbleTier = function () {
            const w = window.innerWidth;
            const h = window.innerHeight;
            if (h <= 430) return 1.4;
            if (w <= 350) return 1.6;
            return 2;
        };

        exports.applyDynamicBubbleScale = function () {
            const gs = utils.$('game-screen');
            if (!gs) return;
            gs.style.setProperty('--bubble-text-scale', String(exports.dynamicBubbleTier()));
        };

        let _scaleTimer = null;
        window.addEventListener('resize', function () {
            if (_scaleTimer) clearTimeout(_scaleTimer);
            _scaleTimer = setTimeout(function () {
                _scaleTimer = null;
                exports.applyDynamicBubbleScale();
                App.get('utilsGame')?.positionBuildHint?.();
            }, 150);
        });

        /** 计算当前生成节奏 — 每次调度都重新读取，数量/速度调整后下一拍即生效 */
        function computeTiming() {
            const duration = config.SPEED_MAP[state.get('speedLevel')] || 10;
            const count = state.get('itemCount');
            const modeId = state.get('currentMode');
            // 拼一拼 / 配一配 / 数学 的字卡更高，屏上数量适当减少，避免叠在一起
            const effectiveCount = (modeId === 'build' || modeId === 'match' || modeId === 'math')
                ? Math.min(count, 4) : count;
            // 屏上数 ≈ effectiveCount → spawnsPerSec = count / duration
            const spawnsPerSec = Math.max(0.5, Math.min(15, effectiveCount / duration));
            return {
                duration,
                effectiveCount,
                intervalMs: Math.max(100, Math.round(1000 / spawnsPerSec))
            };
        }

        /**
         * 启动持续生成
         * @param {{resupply?: boolean}} [options] resupply=false 用于暂停恢复：沿用屏上对象，
         *        不再补铺 2~3 个，避免每次暂停/继续都增加密度。
         */
        exports.startContinuousSpawn = function (options) {
            exports.stopContinuousSpawn();
            exports.applyDynamicBubbleScale();
            bindProximityClick();   // 点击容错（幂等，只绑一次）
            startProximityLoop();
            const resupply = !options || options.resupply !== false;
            // 暂停恢复(resupply=false)时保留车道历史，避免新泡泡叠在已有泡泡上
            if (resupply) _lastSpawnY = [];

            const currentSkin = () => (config.SKINS || []).find(s => s.id === state.get('currentSkin')) || config.SKINS[0];

            /** 成批补发：1 个正确 + 2~3 个干扰，落点与出生进度都随机 */
            const spawnBatchItems = (batch) => {
                const { duration } = computeTiming();
                const skin = currentSkin();
                const vh = window.innerHeight;
                const vw = window.innerWidth;
                const narrow = vw <= 600;
                // 纵向模式：轨道沿水平方向排布，可用跨度是宽度而非高度，
                // 因此安全边距与轨道间距要按 X 计算，复用同一套避让逻辑。
                const vertical = isVerticalFlow();
                const trackSpan = (vertical ? vw : vh);
                const bubbleTextScale = (() => {
                    const raw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bubble-text-scale'));
                    return isFinite(raw) && raw > 0 ? raw : 1;
                })();
                const visualH = (narrow ? 80 : 100) + (bubbleTextScale - 1) * 55;
                const topSafePx = narrow ? 180 : 145;
                // 纵向：左右各留 10% 与半个泡泡宽度，避免泡泡贴着屏幕边缘（手势区）出现
                const MIN_Y = vertical
                    ? Math.max(6, 10)
                    : Math.max(4, topSafePx / vh * 100);
                const MAX_Y = vertical
                    ? Math.min(94, 90)
                    : Math.max(MIN_Y + 2, Math.min(94, (vh - visualH - 10) / vh * 100));
                const gapPct = vertical
                    ? Math.max(14, (visualH + 16) / vw * 100)
                    : Math.max(8, (visualH + 10) / vh * 100);
                const emitters = batch.map(item => () => {
                    let y = MIN_Y + Math.random() * (MAX_Y - MIN_Y);
                    let bestY = y;
                    let bestGap = -Infinity;
                    for (let tries = 0; tries < 20; tries++) {
                        const refs = _lastSpawnY;
                        const minGap = refs.length
                            ? Math.min.apply(null, refs.map(ly => Math.abs(ly - y)))
                            : Infinity;
                        if (minGap >= gapPct) { bestY = y; break; }
                        if (minGap > bestGap) { bestGap = minGap; bestY = y; }
                        y = MIN_Y + Math.random() * (MAX_Y - MIN_Y);
                    }
                    _lastSpawnY.push(bestY);
                    if (_lastSpawnY.length > 8) _lastSpawnY.shift();
                    // 出生进度随机（0~12%）：同批泡泡的进入位置不同，
                    // 「最右边 / 最新」不再固定对应正确答案；干扰项寿命更短，防止快速作答时堆积
                    const isDecoy = !item._isNeed;
                    exports.spawnFlyingOne(item, duration, skin, bestY, visualH, {
                        startProgress: Math.random() * 0.12,
                        durationFactor: isDecoy ? 0.6 : 1
                    });
                });
                // batch 已由 modes.pickBatch 洗牌，逐个错开发射后出场顺序依旧随机，
                // 不会出现「最新那个必是正确答案」。
                emitStaggered(emitters);
            };

            /** 随机延迟后再补一批：避免「点对 → 马上出 → 必定正确」的固定节奏。
                数学为纯选项流星雨，短延迟让泡泡连续不断档；拼一拼保留较长的随机节奏。 */
            const scheduleBatch = () => {
                if (_batchPending) return;
                _batchPending = true;
                const fireBatch = () => {
                    const isMath = state.get('currentMode') === 'math';
                    const delay = isMath
                        ? 90 + Math.random() * 160          // 数学：90~250ms，衔接换题几乎无空窗
                        : 250 + Math.random() * 850;        // 拼一拼：沿用原随机节奏
                    _batchTimer = setTimeout(() => {
                        _batchTimer = null;
                        // 上一批/铺底尚未出完：稍后再试，避免两批泡泡的出生时刻撞在一起
                        if (_emitPending > 0) { fireBatch(); return; }
                        _batchPending = false;
                        if (!state.get('gameActive') || state.get('paused') || !tickSpawn) return;
                        const batch = modes.pickBatch ? modes.pickBatch() : null;
                        if (batch && batch.length) spawnBatchItems(batch);
                    }, delay);
                };
                fireBatch();
            };

            /**
             * 生成一个飞行物（含 Y 位置避让 + 可见性修正）
             * @param {boolean} fromStagger true=来自开局铺底的错开队列（不受"队列忙"守卫约束）
             */
            const tick = (fromStagger) => {
                if (!state.get('gameActive') || state.get('paused')) return;
                // 错开发射进行中：持续生成的本拍跳过，避免与补发/铺底撞在同一时刻叠出两个泡泡。
                // 来自错开队列自身的发射（fromStagger）不受此限，确保队列里的每一个都如期出生。
                if (!fromStagger && _emitPending > 0) return;
                // 动态拼句：正确 token 缺场时只排"随机延迟的成批补发"，不单独补正确项
                const batch = modes.pickBatch ? modes.pickBatch() : null;
                if (batch && batch.length) { scheduleBatch(); return; }
                // 拼句屏上数量封顶：成批补发会带干扰项，普通生成只在不拥挤时补
                if (state.get('currentMode') === 'build') {
                    const live = (state.all().flyingElements || []).filter(el =>
                        el && el.isConnected && !el.classList.contains('already-clicked')).length;
                    if (live >= 8) return;
                }
                const { duration } = computeTiming();
                const skin = currentSkin();
                const item = modes.pickSpawnItem();
                if (!item) return;
                // 同屏同文本严格去重：按稳定显示形态比较（不用 emoji / 索引），
                // 屏上同一词最多一份；目标已在场时也由各模式优先补干扰词。
                const displayText = modes.getDisplayText(item);
                const duplicated = (state.all().flyingElements || []).some(el =>
                    el && el.isConnected && !el.classList.contains('already-clicked')
                    && el.dataset.itemText === displayText
                );
                if (duplicated) return;

                // ===== 轨道位置（避免重叠 + 保证整个飞行物可见）=====
                // 横屏：Y 是垂直轨道；竖屏纵向：同一变量改为水平列位置，逻辑对称复用。
                const vh = window.innerHeight;
                const vw = window.innerWidth;
                const vertical = isVerticalFlow();
                const narrow = vw <= 600;
                const noEmojiMode = state.get('currentMode') === 'build'
                    || state.get('currentMode') === 'match'
                    || state.get('currentMode') === 'math';
                // 顶部安全区：找一找 / 配一配 要避开目标提示框；拼一拼目标框已隐藏，只避开槽位面板
                const topSafePx = state.get('currentMode') === 'build'
                    ? (narrow ? 180 : 145)
                    : (narrow ? 168 : 195);
                // 视觉高度估算（v2.8：泡泡文字统一倍率 ×2，按倍率增加轨道间距防压字）
                const bubbleTextScale = (() => {
                    const raw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bubble-text-scale'));
                    return isFinite(raw) && raw > 0 ? raw : 1;
                })();
                const baseVisualH = noEmojiMode
                    ? (narrow ? 80 : 100)
                    : (narrow ? 90 : 110);
                const visualH = baseVisualH + (bubbleTextScale - 1) * (noEmojiMode ? 55 : 50);
                // 纵向：轨道跨度取宽度，间距按泡泡宽度换算；横屏仍按视口高度
                const gapPct = vertical
                    ? Math.max(14, (visualH + 16) / vw * 100)
                    : Math.max(8, (visualH + 10) / vh * 100);
                const MIN_Y = vertical
                    ? 8
                    : Math.max(4, topSafePx / vh * 100);
                const MAX_Y = vertical
                    ? 92
                    : Math.max(MIN_Y + 2, Math.min(94, (vh - visualH - 10) / vh * 100));
                // 轨道避让：优先找与最近 8 个生成点都拉开 gapPct 的位置；
                // 若 20 次都没找到（泡泡多、可用轨道少），取"最小间距最大"的候选，
                // 避免随机落点扎堆造成同车道重叠（速度差只影响前后距离，不会自动错开 Y）。
                let y = MIN_Y + Math.random() * (MAX_Y - MIN_Y);
                let bestY = y;
                let bestGap = -Infinity;
                for (let tries = 0; tries < 20; tries++) {
                    const minGap = _lastSpawnY.length
                        ? Math.min.apply(null, _lastSpawnY.map(ly => Math.abs(ly - y)))
                        : Infinity;
                    if (minGap >= gapPct) { bestY = y; break; }
                    if (minGap > bestGap) { bestGap = minGap; bestY = y; }
                    y = MIN_Y + Math.random() * (MAX_Y - MIN_Y);
                }
                y = bestY;
                _lastSpawnY.push(y);
                if (_lastSpawnY.length > 8) _lastSpawnY.shift();

                exports.spawnFlyingOne(item, duration, skin, y, visualH);
            };

            tickSpawn = tick;
            /** 点对/换题后请求补发：只排"随机延迟的成批补发"，不会立刻单独出正确项 */
            exports.requestRefill = function () {
                if (!tickSpawn) return;
                const batch = modes.pickBatch ? modes.pickBatch() : null;
                if (batch && batch.length) scheduleBatch();
            };
            if (resupply) {
                // 开局铺 2~3 个，避免孩子盯着空屏等；但逐个错开发射，
                // 不在同一瞬间把多个大字卡叠到出生点（暂停恢复不补铺）
                const initial = Math.min(3, Math.max(2, computeTiming().effectiveCount));
                emitStaggered(Array.from({ length: initial }, () => () => tick(true)));
            }
            scheduleNext();
        };

        /** 递归调度而非固定 setInterval — 每拍重算间隔，数量/速度实时调整无需重启本局 */
        function scheduleNext() {
            if (_spawnTimer) clearTimeout(_spawnTimer);
            _spawnTimer = setTimeout(() => {
                _spawnTimer = null;
                if (!state.get('gameActive') || state.get('paused') || !tickSpawn) return;
                tickSpawn();
                scheduleNext();
            }, computeTiming().intervalMs);
        }

        /** 停止持续生成 */
        exports.stopContinuousSpawn = function () {
            if (_spawnTimer) { clearTimeout(_spawnTimer); _spawnTimer = null; }
            if (_batchTimer) { clearTimeout(_batchTimer); _batchTimer = null; }
            _batchPending = false;
            clearStaggerQueue();
            stopProximityLoop();
            resetProximityRates();
            tickSpawn = null;
        };

        // ================================================================
        //  临近减速（磁性辅助）— 只改动画播放速率，不参与命中判定
        // ================================================================

        /** 光标/触点位置更新（game.js 接线，桌面 mousemove，移动端 touchstart/touchmove） */
        exports.updatePointer = function (x, y, touch) {
            _pointer.x = x;
            _pointer.y = y;
            _pointer.active = true;
            _pointer.touch = !!touch;
        };

        /** 光标离开或手指抬起 — 平滑恢复原速 */
        exports.clearPointer = function () {
            _pointer.active = false;
        };

        /** 速度档变化：把在飞对象换算成新的基准速率，位置不跳变 */
        exports.applySpeedToFlying = function () {
            const newDur = config.SPEED_MAP[state.get('speedLevel')] || 10;
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected) return;
                const spawnDur = Number(el.dataset.spawnDuration);
                if (!spawnDur) return;
                // 速度档只调整整体基准，个体系数必须保留（否则改速度档 = 重新随机）
                el._baseRate = (spawnDur / newDur) * (el._speedFactor || 1);
                applyComposedRate(el);
            });
        };

        /** 飞行物可见矩形（拆字/反义词容器 0 尺寸时改用下方标签） */
        function visibleRect(el) {
            let r = el.getBoundingClientRect();
            if (!r.width || !r.height) {
                const lb = el.querySelector('.flying-label');
                if (lb) r = lb.getBoundingClientRect();
            }
            return r;
        }

        /** 计算某个飞行物的目标速率：0 距离=minRate，半径外=1，中间用 smoothstep 过渡 */
        function targetProximityRate(el) {
            if (!_pointer.active) return 1;
            const r = visibleRect(el);
            if (!r || (!r.width && !r.height)) return 1;
            const dx = Math.max(r.left - _pointer.x, 0, _pointer.x - r.right);
            const dy = Math.max(r.top - _pointer.y, 0, _pointer.y - r.bottom);
            const dist = Math.hypot(dx, dy);
            const radius = _pointer.touch ? PROX_TOUCH_RADIUS : PROX_RADIUS;
            if (dist >= radius) return 1;
            const t = dist / radius;
            const eased = t * t * (3 - 2 * t);   // 距离越近减速越明显，边缘处变化柔和
            return PROX_MIN_RATE + (1 - PROX_MIN_RATE) * eased;
        }

        /** 组合基准速率（速度档）与临近减速因子，写入 Web Animations 的 playbackRate */
        function applyComposedRate(el) {
            const base = el._baseRate || 1;
            const prox = el._proxRate == null ? 1 : el._proxRate;
            setAnimationRate(el, base * prox);
        }

        function setAnimationRate(el, rate) {
            if (typeof el.getAnimations !== 'function') return;   // 旧浏览器降级：不做临近减速
            let anim = el._flyAnimation;
            if (!anim || anim.playState === 'idle') {
                const list = el.getAnimations();
                anim = list && list[0];
                el._flyAnimation = anim;
            }
            if (!anim) return;
            if (anim.playbackRate !== rate) anim.playbackRate = rate;
        }

        function startProximityLoop() {
            if (_proxRaf != null) return;
            _proxLastMeasure = 0;
            _proxLastFrame = 0;
            _proxRaf = requestAnimationFrame(stepProximity);
        }

        function stopProximityLoop() {
            if (_proxRaf != null) {
                cancelAnimationFrame(_proxRaf);
                _proxRaf = null;
            }
            _pointer.active = false;
        }

        /** 恢复所有在飞对象为原速（暂停/结束/重开时调用） */
        function resetProximityRates() {
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected) return;
                el._proxRate = 1;
                applyComposedRate(el);
            });
        }

        /**
         * 每帧只做指数平滑与 playbackRate 写入；矩形测量按 measureIntervalMs 节流，
         * 20 个飞行物时测量成本约 20 次/50ms，不在鼠标事件里做全量重排。
         */
        function stepProximity(now) {
            _proxRaf = requestAnimationFrame(stepProximity);
            if (!state.get('gameActive') || state.get('paused')) {
                _proxLastFrame = now;
                return;
            }
            const dt = _proxLastFrame ? Math.min(64, now - _proxLastFrame) : 16;
            _proxLastFrame = now;

            const measure = now - _proxLastMeasure >= PROX_MEASURE_MS;
            if (measure) _proxLastMeasure = now;

            const els = state.all().flyingElements || [];
            for (let i = 0; i < els.length; i++) {
                const el = els[i];
                if (!el.isConnected || el.classList.contains('already-clicked')) continue;
                if (measure) el._proxTarget = targetProximityRate(el);
                const target = el._proxTarget == null ? 1 : el._proxTarget;
                const cur = el._proxRate == null ? 1 : el._proxRate;
                const k = 1 - Math.exp(-dt / PROX_EASE_TAU);
                let next = cur + (target - cur) * k;
                if (Math.abs(next - target) < 0.01) next = target;
                el._proxRate = next;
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

            stage.addEventListener('click', (e) => {
                if (state.get('fighterMode')) return;   // 战斗机模式由导弹碰撞检测处理（已有 ±12% 容差）
                if (!state.get('gameActive') || state.get('paused')) return;
                // 点在 UI 控件上不参与容错命中
                if (e.target.closest('#target-display, #target-box, button, .replay-btn, #skin-badge, .phrase-slot-panel, #phrase-slot-panel')) return;

                const TOLERANCE = 72;   // 容错半径（px）— 移动目标 + 儿童点击精度，宁大勿小
                let best = null, bestD = Infinity;
                state.all().flyingElements.forEach(el => {
                    if (el.classList.contains('already-clicked')) return;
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
                    const item = best._itemData || { text: best.dataset.itemText, emoji: '' };
                    game.handleFlyingClick(best, item, best.dataset.itemText);
                }
            });
        }

        /**
         * 同车道超车防护（不改写 30% 区间，仅约束生成时刻的个体系数）：
         * 新泡泡比同车道前方泡泡快、且按速度差会在对方飞出屏幕前追上时，
         * 把新泡泡系数压到"刚好追不上"的上限。
         * 推导：p_old 为前方已飞进度，W 为泡泡宽度，D 为整段位移（100vw+200px）。
         *   不追上的条件 f_new ≤ f_old × (1 + W/D) / (1 - p_old)
         * 该判断只看基准系数，不含临近减速（临近减速只影响指针附近，不改变车道位置关系）。
         * @param {number} laneY 新泡泡生成时的 top(%)
         * @param {number} visualH 视觉高度（px），用于判断是否同车道
         * @returns {number} 允许的最大速度系数
         */
        function laneSpeedCap(laneY, visualH) {
            let cap = SPEED.max;
            const els = state.all().flyingElements || [];
            // 纵向模式下 laneY 代表列位置(%)，同轨判断要换成水平方向，
            // 否则所有列都会被当成"同一轨道"而被互相限速。
            const vertical = isVerticalFlow();
            const span = vertical ? window.innerWidth : window.innerHeight;
            const D = vertical ? (window.innerHeight + 200) : (window.innerWidth + 200);   // 与 CSS 关键帧总位移一致
            els.forEach(el => {
                if (!el || !el.isConnected || el.classList.contains('already-clicked')) return;
                const fOld = Number(el.dataset.speedFactor);
                const pct = parseFloat(el.dataset.topPct);
                if (!isFinite(fOld) || !isFinite(pct)) return;
                const dyPx = Math.abs(pct - laneY) / 100 * span;
                const band = parseFloat(el.dataset.visualH) || visualH || 120;
                if (dyPx > band * 0.8) return;   // 不同车道，允许并行/超车
                const anim = el._flyAnimation || (el.getAnimations && el.getAnimations()[0]);
                if (!anim || !isFinite(anim.currentTime)) return;
                const durMs = (Number(el.dataset.spawnDuration) || 10) * 1000;
                const p0 = Math.max(0, Math.min(1, anim.currentTime / durMs));
                if (p0 >= 0.98) return;   // 对方即将出屏，无需约束
                const rect = visibleRect(el);
                const w = rect.width > 0 ? rect.width : 120;
                const bound = fOld * (1 + (w + 8) / D) / (1 - p0);
                if (bound < cap) cap = bound;
            });
            return Math.max(SPEED.min, Math.min(SPEED.max, cap));
        }

        /**
         * 正确 token 原地回收：在可见寿命 65% 处跳回 12% 继续飞（同一元素、同一 DOM 位置）。
         * 屏上始终保留一份可点，且不会产生"最新出现的那个必对"的新泡泡。
         */
        function scheduleNeedRecycle(el, displayText, bornProgress, duration) {
            const RECYCLE_AT = 0.65;
            const delay = Math.max(200, (RECYCLE_AT - bornProgress) * duration * 1000);
            el._needRecycleTimer = setTimeout(() => {
                el._needRecycleTimer = null;
                if (!el.isConnected || el.classList.contains('already-clicked')) return;
                if (!state.get('gameActive') || state.get('paused')) return;
                if (state.get('currentMode') !== 'build') return;
                const chars = state.get('phraseChars') || [];
                if (chars[state.get('phraseNextIdx') || 0] !== displayText) return;
                const anims = el.getAnimations ? el.getAnimations() : [];
                const a = anims[0];
                if (!a || !a.effect || !a.effect.getTiming) return;
                const d = a.effect.getTiming().duration;
                const total = (typeof d === 'number' && d > 0) ? d : duration * 1000;
                a.pause();
                a.currentTime = total * 0.12;
                if (a.play) a.play();
                scheduleNeedRecycle(el, displayText, 0.12, duration);
            }, delay);
        }

        /** 生成单个飞行物 */
        exports.spawnFlyingOne = function (item, duration, skin, laneY, visualH, options) {
            const displayText = modes.getDisplayText(item);
            const noEmoji = modes.shouldSkipEmoji(item);
            // emoji 为空（部分汉字/词语）时回退到皮肤默认图标，避免泡泡没有图标
            const emoji = noEmoji ? '' : App.get('visuals').resolveCarrierEmoji(item, skin && skin.flying);

            const flying = document.createElement('div');
            flying.className = 'flying-item';
            if (skin.motion && !noEmoji) flying.classList.add(skin.motion);

            // 竖屏纵向模式：laneY 被当作「列位置(%)」使用，泡泡从底部升起。
            // 横屏保持原样：left 固定在屏外右侧，laneY 是垂直轨道。
            const vertical = isVerticalFlow();
            if (vertical) flying.classList.add('flow-up');
            flying.style.left = vertical ? (laneY + '%') : '100%';
            flying.style.top = vertical ? '100%' : (laneY + '%');
            // 单次生成可带寿命系数：成批补发的干扰项寿命更短，避免快速作答时泡泡堆积
            const durFactor = options && Number(options.durationFactor);
            const durSec = duration * (isFinite(durFactor) && durFactor > 0 ? durFactor : 1);
            flying.style.animationDuration = durSec + 's';
            // 负延迟 = 出生即已在途中：动态拼句补出"当前该点的 token"时用它，
            // 保证补出的泡泡立刻出现在屏内可点，而不是从屏幕外慢慢飘进来。
            const startProgress = options && Number(options.startProgress);
            const bornProgress = (isFinite(startProgress) && startProgress > 0) ? Math.min(0.6, startProgress) : 0;
            if (bornProgress > 0) {
                flying.style.animationDelay = '-' + (durSec * bornProgress).toFixed(2) + 's';
            }
            // 记录生成时时长：速度档实时调整时用 spawnDur / newDur 换算基准速率，避免位置跳变
            flying.dataset.spawnDuration = String(durSec);
            flying.dataset.visualH = String(visualH || 120);
            // 个体系数：区间内均匀抽取，再按同车道超车防护封顶；一旦写入即固定（暂停/改速度档都不重新随机）
            const draw = SPEED.min + Math.random() * (SPEED.max - SPEED.min);
            const speedFactor = laneSpeedCap(laneY, visualH);
            flying._speedFactor = Math.min(draw, speedFactor);
            flying.dataset.speedFactor = flying._speedFactor.toFixed(4);
            flying._baseRate = flying._speedFactor;
            flying._proxRate = 1;

            flying.setAttribute('data-text', displayText);

            if (noEmoji) {
                // phraseMode / pairMode — 直接大字显示（v2.6：汉字两行：上=汉字，下=拼音）
                flying.innerHTML = '';
                const label = document.createElement('div');
                label.className = 'flying-label phrase-single-char';
                label.style.cssText = 'position:absolute;bottom:-30px;left:50%;transform:translateX(-50%);font-size:calc(clamp(2.5rem,7vw,4rem) * var(--font-scale) * var(--bubble-text-scale,1));font-weight:800;color:#4B3B33;background:rgba(255,255,255,0.96);padding:4px 14px;border-radius:14px;border:3px solid #FFE6A6;box-shadow:0 5px 14px rgba(140,110,85,0.18);height:auto;min-height:1.6em;line-height:1.15;';
                const render = App.get('render');
                if (item._isMathFraction && render.mathFractionHTML) {
                    label.classList.add('math-frac-label');
                    label.innerHTML = render.mathFractionHTML(displayText);
                } else {
                    label.innerHTML = render.renderHanziWithPinyin(displayText, item.pinyin || '');
                }
                flying.appendChild(label);
            } else {
                // 找一找：载体（泡泡壳 + emoji）+ 单词横向卡片
                flying.classList.add('find-card');
                const carrierHTML = App.get('visuals').renderCarrier(emoji);
                if (carrierHTML) {
                    const emojiEl = document.createElement('span');
                    emojiEl.className = 'flying-emoji';
                    emojiEl.innerHTML = carrierHTML;
                    flying.appendChild(emojiEl);
                }
                const label = document.createElement('div');
                label.className = 'flying-label';
                label.innerHTML = App.get('render').itemToLabelHTML(item, displayText);
                flying.appendChild(label);
            }

            const flyId = ++state.all().globalFlyingCounter;
            flying.dataset.flyId = flyId;
            flying.dataset.topPct = laneY;
            flying.dataset.itemText = displayText;

            // 模式元数据（给碰撞/点击判断用）
            modes.applyItemMetadata(flying, item);
            flying._itemData = item;   // 保留原始 item（phrase/pair 元数据在点击容错时要用）

            flying.onclick = (e) => {
                e.stopPropagation();
                if (state.get('fighterMode')) {
                    // 战斗机模式：一切点击都发射导弹，命中由子弹碰撞判定（不按鼠标位置）
                    const fighter = App.get('fighter');
                    if (fighter && typeof fighter.onFire === 'function') fighter.onFire(e);
                    return;
                }
                game.handleFlyingClick(flying, item, displayText);
            };

            utils.$('flying-items').appendChild(flying);
            state.all().flyingElements.push(flying);

            // 纵向模式：把 left 从「列左边缘」修正为「列中心」，避免不同宽度的气泡
            // 一边贴着轨道线、一边偏出屏幕。宽度需在入 DOM 后实测，此处动画已开始但
            // 只在水平方向微调，肉眼不可见。
            if (vertical) {
                const halfW = (flying.getBoundingClientRect().width || 0) / 2;
                if (halfW > 0) {
                    flying.style.left = `calc(${laneY}% - ${halfW}px)`;
                }
            }

            // 英文单词卡片：强制单行，按视口可用宽度实测收缩（写入 --find-label-fit，下限 0.5）。
            // 预留 96px = 载体（约 1.4×字号）+ 间距 + 两侧安全边距，保证整张卡片不超出屏幕。
            // 载体字号由同一变量派生，因此图形与文字同步缩小，不会出现图大字小的错位。
            if (flying.classList.contains('find-card') && state.get('language') === 'en') {
                const labelEl = flying.querySelector('.flying-label');
                const visuals = App.get('visuals');
                if (labelEl && visuals && visuals.fitTextToWidth) {
                    visuals.fitTextToWidth(labelEl, window.innerWidth - 96, {
                        floor: 0.5,
                        property: '--find-label-fit',
                        target: flying
                    });
                }
            }

            // 兜底夹紧：按真实渲染尺寸修正，确保 emoji + 下方拼音标签整体可见
            // （标签在 flying 下方 75px，字号放大后容易超出屏幕底部/压住顶部提示）
            // 注意：拆字/反义词模式的 flying 容器本身 0 尺寸，必须用 label 的实际范围
            (function clampVisible() {
                // 纵向模式：起点在屏幕下方之外是刻意的（泡泡正从底部升起），
                // 此时不能按「顶部安全线」平移，否则会把它直接拽进屏内、失去上升过程。
                // 只需保证水平方向不越界（left 由列比例决定，正常情况下已在内）。
                if (vertical) return;
                const vr = flying.getBoundingClientRect();
                const labelEl = flying.querySelector('.flying-label');
                const lr = labelEl ? labelEl.getBoundingClientRect() : null;
                const vTop = lr ? Math.min(vr.top, lr.top) : vr.top;
                const vBottom = lr ? Math.max(vr.bottom, lr.bottom) : vr.bottom;
                if (!isFinite(vTop) || !isFinite(vBottom) || vBottom <= vTop) return;
                const vh = window.innerHeight;
                const buildMode = state.get('currentMode') === 'build';
                const topSafe = window.innerWidth <= 600
                    ? (buildMode ? 185 : 160)
                    : (buildMode ? 150 : 185);
                // 按溢出量相对平移：标签可能向上伸出容器（bottom:-30px + 大字号），
                // 直接把容器 top 设为安全线并不够
                const overTop = Math.max(0, topSafe - vTop);
                const overBottom = Math.max(0, vBottom - (vh - 8));
                let shift = 0;
                if (overTop > 0 && overBottom > 0) shift = overTop;   // 整体装不下时优先保证顶部可见
                else if (overTop > 0) shift = overTop;
                else if (overBottom > 0) shift = -overBottom;
                if (shift !== 0) {
                    const parentTop = flying.offsetParent ? flying.offsetParent.getBoundingClientRect().top : 0;
                    const curTopPx = vr.top - parentTop;
                    flying.style.top = (curTopPx + shift) + 'px';
                }
            })();

            flying.addEventListener('animationend', () => {
                const chars = state.get('phraseChars') || [];
                const nextIdx = state.get('phraseNextIdx') || 0;
                const stillNeeded = item && item._isNeed
                    && state.get('currentMode') === 'build'
                    && !flying.classList.contains('already-clicked')
                    && chars[nextIdx] === displayText;
                if (stillNeeded && state.get('gameActive') && !state.get('paused')) {
                    // 正确 token 原地回收重飞：同一个元素、同一 DOM 位置，从右侧重新进入。
                    // 这样屏上始终有一份可点，又不会凭空产生"最新那个必对"的新泡泡。
                    const anims = flying.getAnimations ? flying.getAnimations() : [];
                    const a = anims[0];
                    if (a && a.effect && a.effect.getTiming) {
                        const d = a.effect.getTiming().duration;
                        const total = (typeof d === 'number' && d > 0) ? d : durSec * 1000;
                        // 先暂停再定位再恢复：避免 play() 把已结束的动画重置到 0（屏外）
                        a.pause();
                        a.currentTime = total * 0.12;
                        if (a.play) a.play();
                        scheduleNeedRecycle(flying, displayText, 0.12, durSec);
                        return;
                    }
                }
                // 已有同字副本在场 → 这是"交接"不是漏点，不记失误
                const others = (state.all().flyingElements || []).filter(el =>
                    el && el !== flying && el.isConnected
                    && !el.classList.contains('already-clicked')
                    && el.dataset.itemText === displayText
                );
                if (others.length === 0) game.handleFlyingMissed(flying, item);
                const idx = state.all().flyingElements.indexOf(flying);
                if (idx >= 0) state.all().flyingElements.splice(idx, 1);
                if (flying.parentNode) flying.parentNode.removeChild(flying);
            });

            // 正确 token 启动"原地回收"循环（非正确泡泡按飞行寿命自然回收）
            if (item && item._isNeed) {
                scheduleNeedRecycle(flying, displayText, bornProgress, durSec);
            }
        };

        /** 清空舞台 */
        exports.clearFlyingItems = function () {
            utils.$('flying-items').innerHTML = '';
            utils.$('effects-layer').innerHTML = '';
            state.all().flyingElements = [];
        };

        // 兼容旧全局
        window.startContinuousSpawn = exports.startContinuousSpawn;
        window.stopContinuousSpawn = exports.stopContinuousSpawn;
        window.spawnFlyingOne = exports.spawnFlyingOne;
        window.clearFlyingItems = exports.clearFlyingItems;

    });
})();
