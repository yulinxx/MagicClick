// ====== spawn.js — 持续飞行物生成引擎 ======
(function () {
    'use strict';

    App.register('spawn', function (exports, App) {
        const utils = App.get('utils');
        const config = App.get('config');
        const state = App.get('state');
        const modes = App.get('modes');
        const bubbleMetrics = App.get('bubbleMetrics');
        const actions = App.get('gameActions');

        // 游戏流程在初始化时注册输入处理，生成引擎不反向依赖 game。
        const _inputHandlers = {
            click: null,
            missed: null
        };
        exports.setInputHandlers = function (handlers) {
            _inputHandlers.click = handlers && handlers.click || null;
            _inputHandlers.missed = handlers && handlers.missed || null;
        };

        let _spawnTimer = null;
        let tickSpawn = null;
        // 仅保留调度计数和最后一次 tick 摘要，供 E2E 空场超时快照判断停在哪一步。
        let _lastTick = null;
        let _diagnostics = { starts: 0, stops: 0, ticks: 0, spawned: 0, batches: 0 };
        let _lastSpawnY = [];
        // 车道轮转游标：不同轨道错开出生，避免反复落在同一位置
        let _laneCursor = 0;
        // 动态拼句的成批补发：延迟随机 + 同一时刻只排一批
        let _batchTimer = null;
        let _batchPending = false;
        // 错开发射队列：开局铺底 / 成批补发都通过这里逐个投放，
        // 保证同一时刻最多只有一个泡泡出生，避免多个大字卡叠在一起互相遮挡。
        let _staggerTimers = [];
        // 出生队列里暂时停在屏幕外的卡片：到点才显示，避免 e2e/可见性检查把排队卡片当作越界
        let _revealTimers = [];
        // 队列中尚未出生的泡泡数（含立即发射的那一个）。持续生成的 tick 据此让路，
        // 保证错开队列执行期间不会被持续 tick 插进来叠出泡泡。
        let _emitPending = 0;

        /**
         * 是否纵向飞行（手机竖屏）：泡泡从屏幕底部升起、自下而上穿过。
         * 判定依据实际视口比例而非 UA——手机横屏、平板竖屏都按真实宽高决定，
         * 桌面窄窗（宽度大但高度更大）同样会得到纵向，视觉上依旧合理。
         */
        function isVerticalFlow() {
            // 严格按屏幕方向：竖屏自下而上，横屏自右向左；不设高度门槛。
            return App.get('layout').isPortrait(window);
        }
        exports.isVerticalFlow = isVerticalFlow;

        // ================================================================
        // 手机竖屏 · 动态玩法密度控制（儿童友好）
        // ----------------------------------------------------------------
        // 竖屏只有约 3 条可用列（轨道宽度按卡片宽度算），实测同屏能堆到 7 个，
        // 且整批自下而上移动 —— 低龄孩子既要追目标又要从 7 个里辨认，负担过重。
        // 只针对「手机竖屏 + 动态」收紧；横屏/平板/静态玩法完全不生效。
        // ================================================================
        const MOBILE_PORTRAIT_LIVE_CAP = 4;   // 同屏可见飞行物软上限
        const MOBILE_PORTRAIT_BATCH_DECOYS = 1; // 成批补发时的干扰项数量（原来 2~3）

        function spawnPolicy() {
            return modes.getCapability ? modes.getCapability('spawn') : {};
        }

        /** 换题后让上一题的飞行物退出判定与生成统计，但保留节点自然淡出。 */
        function isExpiredFlying(el) {
            return !!(el && el.classList
                && (el.classList.contains('target-expired') || el.classList.contains('math-choice-expired')));
        }

        /** 排队卡片到点才显示；若已属于上一题，直接回收，不能以半透明状态作为新泡泡出现。 */
        function revealQueuedFlying(el) {
            if (!el || !el.isConnected || el.classList.contains('already-clicked')) return;
            if (isExpiredFlying(el)) {
                const list = state.all().flyingElements || [];
                const idx = list.indexOf(el);
                if (idx >= 0) list.splice(idx, 1);
                el.remove();
                return;
            }
            el.style.display = '';
            el.style.animationPlayState = '';
        }

        /**
         * 动态玩法换题不清屏：旧泡泡降低存在感并停止响应点击，
         * 但仍按各自的飞行寿命自然离场，不做延时集体删除。
         * 已点中的命中动画由 game 层负责，不能被这里提前移除。
         */
        exports.expireCurrentChoices = function () {
            // 旧题尚未出生的批次不能在新题解锁后继续混入画面。
            cancelPendingSpawns();
            (state.all().flyingElements || []).slice().forEach(el => {
                if (!el || !el.isConnected || el.classList.contains('static-bubble')) return;
                if (el.classList.contains('already-clicked') || isExpiredFlying(el)) return;
                el.classList.add('target-expired');
                el.dataset.expired = 'true';
                el.onclick = null;
                if (el._needRecycleTimer) {
                    clearTimeout(el._needRecycleTimer);
                    el._needRecycleTimer = null;
                }
            });
        };

        function isMobilePortraitDynamic() {
            if (window.innerWidth > 600 || !isVerticalFlow()) return false;
            // 静态玩法不走持续生成引擎；这里再判断一次，避免未来调用方误用
            return state.get('playStyle') !== 'static';
        }
        exports.isMobilePortraitDynamic = isMobilePortraitDynamic;

        /** 当前视口内可见飞行物数量（复用 screenProbe 的统一口径） */
        function visibleFlyingCount() {
            const probe = App.get('screenProbe');
            return probe && typeof probe.visibleItems === 'function'
                ? probe.visibleItems().length
                : 0;
        }

        /**
         * 竖屏动态下是否还有空位。
         * 候选里若包含当前目标文本则永远放行（答案必须能被点到）；
         * 其余情况达到上限就跳过这一拍，等前面的飞走再补。
         * @param {object} [item] 待生成的候选；不传则只判断数量
         */
        function mobilePortraitHasRoom(item) {
            if (!isMobilePortraitDynamic()) return true;
            if (visibleFlyingCount() < MOBILE_PORTRAIT_LIVE_CAP) return true;
            // 保证答案可点：候选项就是要找的目标时不受上限约束
            if (item && isTargetCandidate(item)) return true;
            return false;
        }

        /** 候选项是否正是当前题面要找的答案（答案缺场时 modes 会立刻补发它） */
        function isTargetCandidate(item) {
            if (!item) return false;
            // build / pair-word 这两个批量玩法自带标记
            if (item._isNeed || item._isAnswer) return true;
            // find 类玩法：用题面文本与候选文本比对。
            // 必须走与判题完全相同的口径 —— judgeText() 归一繁简 + toLowerCase() 忽略大小写，
            // 否则英文题面「Q」与候选「q」会被当成两个不同的东西，答案会被限流挡掉。
            const target = state.get('currentTarget');
            const targetText = target && (target.displayText || target.text);
            if (!targetText) return false;
            const displayText = modes.getDisplayText ? modes.getDisplayText(item) : item.text;
            if (displayText == null) return false;
            const judge = modes.judgeText || ((x) => String(x));
            return judge(displayText).toLowerCase() === judge(targetText).toLowerCase();
        }
        exports.mobilePortraitHasRoom = mobilePortraitHasRoom;

        /**
         * 竖屏动态下裁剪成批补发：保留全部正确项（_isNeed / _isAnswer），
         * 干扰项只留 1 个。batch 本身已洗牌，裁剪后再洗一次保持答案位置随机。
         */
        function trimBatchForMobilePortrait(batch) {
            if (!isMobilePortraitDynamic() || !Array.isArray(batch)) return batch;
            const needed = batch.filter(it => it && (it._isNeed || it._isAnswer));
            const decoys = batch.filter(it => !(it && (it._isNeed || it._isAnswer)));
            if (decoys.length <= MOBILE_PORTRAIT_BATCH_DECOYS) return batch;
            const out = needed.concat(utils.shuffle(decoys.slice()).slice(0, MOBILE_PORTRAIT_BATCH_DECOYS));
            utils.shuffle(out);
            return out;
        }
        exports.trimBatchForMobilePortrait = trimBatchForMobilePortrait;

        // 落雪主题：无论横竖屏都用「列车道 + 从上往下飘落」，不跟随默认横向/上升方向。
        let _snowfallActive = false;

        // ===== Skin behavior policy (Step 1): decouple behavior from core =====
        // Skins declare visuals/strategy; core consumes capabilities (no skin-id branches).
        function asObj(v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? v : null; }
        function resolveSkinPolicy(skin) {
            const src = skin || {};
            const policy = asObj(src.spawnPolicy) || {};
            const decor = asObj(src.decor) || {};
            const motion = String(src.motion || '');
            const flow = String(policy.flow || '');
            const scatter = policy.scatter === true;
            const downFlow = flow === 'down';
            const rain = asObj(decor.rain);
            const floor = asObj(decor.floor);
            return {
                motion, downFlow, scatter,
                decor: {
                    rain: rain ? { type: String(rain.type || 'snow'), count: Number(rain.count) || 14 } : null,
                    floor: (floor && Array.isArray(floor.items) && floor.items.length)
                        ? { items: floor.items, motion: String(floor.motion || 'sway') }
                        : null
                }
            };
        }
        function currentSkinObject() {
            const skins = config.SKINS || [];
            return skins.find(s => s.id === state.get('currentSkin')) || skins[0] || null;
        }
        function currentSkinPolicy() { return resolveSkinPolicy(currentSkinObject()); }

        /** Bottom decor: declared by skin decor.floor */
        exports.syncSkinFloor = function (skin) {
            const stage = utils.$('stage');
            if (!stage) return;
            let layer = stage.querySelector('.skin-floor');
            const floor = resolveSkinPolicy(skin).decor.floor;
            if (!floor || !Array.isArray(floor.items) || !floor.items.length) {
                if (layer) layer.remove();
                return;
            }
            if (layer && layer.dataset.skin === (skin && skin.id || '')) return;
            if (layer) layer.remove();
            layer = document.createElement('div');
            layer.className = 'skin-floor skin-floor--' + floor.motion;
            layer.dataset.skin = (skin && skin.id) || '';
            layer.setAttribute('aria-hidden', 'true');
            const COUNT = 7;
            for (let i = 0; i < COUNT; i++) {
                const item = document.createElement('span');
                item.className = 'skin-floor-item';
                item.textContent = floor.items[i % floor.items.length];
                item.style.left = (12 + (i + Math.random() * 0.6) * (76 / COUNT)).toFixed(1) + '%';
                item.style.fontSize = (1.1 + Math.random() * 0.7).toFixed(2) + 'rem';
                item.style.animationDuration = (4 + Math.random() * 4).toFixed(1) + 's';
                item.style.animationDelay = (-Math.random() * 8).toFixed(1) + 's';
                layer.appendChild(item);
            }
            stage.insertBefore(layer, stage.firstChild || null);
        };

        /** Snowfall rain decor: declared by skin decor.rain */
        exports.syncSnowRain = function (enabled, skin) {
            const stage = utils.$('stage');
            if (!stage) return;
            let layer = stage.querySelector('.snow-rain');
            const policy = resolveSkinPolicy(skin || currentSkinObject());
            const rain = policy.decor.rain;
            if (!enabled || !rain) {
                if (layer) layer.remove();
                return;
            }
            if (!layer) {
                layer = document.createElement('div');
                layer.className = 'snow-rain';
                layer.setAttribute('aria-hidden', 'true');
                stage.insertBefore(layer, stage.firstChild || null);
            }
            if (layer.childElementCount) return;
            const FLAKES = 14;
            const flakeCount = Math.max(6, Number(rain.count) || FLAKES);
            for (let i = 0; i < flakeCount; i++) {
                const flake = document.createElement('span');
                flake.className = 'snow-flake';
                flake.textContent = i % 3 === 0 ? '❄' : (i % 3 === 1 ? '❅' : '❆');
                flake.style.left = (Math.random() * 100).toFixed(1) + '%';
                flake.style.fontSize = (0.7 + Math.random() * 0.9).toFixed(2) + 'rem';
                flake.style.opacity = (0.45 + Math.random() * 0.45).toFixed(2);
                flake.style.setProperty('--flake-sway', ((Math.random() * 2 - 1) * 26).toFixed(1) + 'px');
                flake.style.animationDuration = (9 + Math.random() * 8).toFixed(1) + 's';
                flake.style.animationDelay = (-Math.random() * 14).toFixed(1) + 's';
                layer.appendChild(flake);
            }
        };

        /** Unified entry: apply scene decor declared by skin (core no longer knows skin ids). */
        exports.applySkinDecor = function (skin) {
            const policy = resolveSkinPolicy(skin);
            exports.syncSnowRain(!!(policy.decor.rain && policy.decor.rain.type === 'snow'), skin);
            exports.syncSkinFloor(skin);
        };

        function isColumnFlow() {
            return isVerticalFlow() || _snowfallActive;
        }
        exports.isColumnFlow = isColumnFlow;

        function isRendered(el) {
            if (!el || !el.isConnected) return false;
            const cs = getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
        }

        function stageRect() {
            const stage = utils.$('stage');
            return stage ? stage.getBoundingClientRect() : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
        }

        /** 底部浮钮/提示的真实占用：动态轨道不能只按屏幕高度估算。 */
        function bottomSafePx() {
            const sr = stageRect();
            let top = sr.top + sr.height - 8;
            [
                document.querySelector('.mode-hint'),
                document.querySelector('.mode-speed-bar'),
                utils.$('order-style-switch'),
                utils.$('level-switch'),
                utils.$('skin-badge')
            ].forEach(el => {
                if (!isRendered(el)) return;
                const r = el.getBoundingClientRect();
                if (r.height > 0) top = Math.min(top, r.top);
            });
            return Math.max(0, sr.top + sr.height - top + 8);
        }
        exports.bottomSafePx = bottomSafePx;

        /**
         * 顶部安全区取同一视口中可见控件的最低下沿，不累加多个悬浮层高度。
         * 竖屏只避让实体拼句槽位，避免题面压缩自下而上的整条轨道；
         * 横屏字卡与 HUD 共用垂直空间，还必须避让顶栏、题面和「换一个」。
         */
        function topSafePx() {
            const sr = stageRect();
            let bottom = sr.top;
            const topEls = [utils.$('phrase-slot-panel')];
            if (!isVerticalFlow()) {
                topEls.push(
                    document.querySelector('.game-header'),
                    utils.$('target-display'),
                    utils.$('skip-target-btn')
                );
            }
            topEls.forEach(el => {
                if (!isRendered(el)) return;
                const r = el.getBoundingClientRect();
                if (r.height > 0) bottom = Math.max(bottom, r.bottom);
            });
            // 统一的顶部留白：轨道生成、运行时夹取和竖屏上升终点共用这一个边界。
            return Math.max(0, bottom - sr.top + 10);
        }
        exports.topSafePx = topSafePx;

        /** 底部生物动画最多再偏移约 30px，轨道与底部控件之间额外留量。 */
        const TRACK_MOTION_PAD = 22;
        /** 横屏跳/飞等关键帧自身还会向上偏移约 30px，只用于防止卡片被舞台裁掉。 */
        const TOP_MOTION_PAD = 34;

        function trackRange(vertical, visualH) {
            const sr = stageRect();
            const span = vertical ? sr.width : sr.height;
            // 横向 top 是卡片顶部；topSafePx 已包含横屏 HUD，这里另留动画防裁切余量。
            const minY = vertical ? 8
                : Math.max(0, (topSafePx() + TOP_MOTION_PAD) / Math.max(1, sr.height) * 100);
            const bottomSafe = vertical ? 10 : bottomSafePx() + TRACK_MOTION_PAD;
            const maxByHeight = (sr.height - visualH - bottomSafe) / Math.max(1, sr.height) * 100;
            // 极矮视口也不能把上限算到上限以下；后续按真实卡片尺寸再夹取。
            const maxY = vertical
                ? 92
                : utils.clamp(maxByHeight, minY, 94);
            return { minY, maxY, span };
        }

        // 最近生成的卡片实测高度/宽度：估算值往往偏大，会把可用轨道算得比实际更窄。
        let _measuredVisualH = 0;
        let _measuredVisualW = 0;

        // ====== 幽暗森林等「乱形散落」皮肤：文字框随机形状 + 随机落点 + 四面八方离场 ======
        // 每个形状对应 style-skins.css 中的 .chaos-shape-N；数量与 CSS 保持一致。
        const SCATTER_SHAPE_COUNT = 14;
        exports.SCATTER_SHAPE_COUNT = SCATTER_SHAPE_COUNT;

        // 黑白 + 多档灰阶：每张随机纸片独立抽底色；文字色在 CSS 里配对。
        const SCATTER_TONE_CLASSES = [
            '', 'chaos-inverted',
            'chaos-gray-1', 'chaos-gray-2', 'chaos-gray-3', 'chaos-gray-4',
            'chaos-gray-5', 'chaos-gray-6', 'chaos-gray-7', 'chaos-gray-8'
        ];
        exports.SCATTER_TONE_CLASSES = SCATTER_TONE_CLASSES;

        // 线条几何皮肤：给动态飞行文字挂一个几何形状底
        function laneVisualH(estimate) {
            return _measuredVisualH > 0 ? Math.min(estimate, Math.max(48, _measuredVisualH)) : estimate;
        }

        /**
         * 车道间距要按「垂直于飞行方向」的卡片尺寸算：
         * 竖屏左右分列 → 用卡片宽度；横屏上下分轨 → 用卡片高度。
         * 之前竖屏误用高度，列距远小于词卡宽度，必然横向重叠。
         */
        function laneCardSize(visualH, vertical) {
            if (vertical) {
                return _measuredVisualW > 0
                    ? Math.max(64, _measuredVisualW)
                    : Math.max(110, visualH * 2.6);
            }
            return Math.max(40, visualH);
        }

        /**
         * 在轨道内挑选落点：按卡片实测高度划分离散车道，再在最近 8 个出生点中
         * 选间距最大的车道，并强制避开刚刚用过的那条。纯随机重试在窄轨道里
         * 会出现连续同点（横屏时一整排泡泡互相遮挡），这里用确定性分车道兜底。
         */
        /** 当前屏上（以及最近出生）的轨道参考点，竖屏看 X、横屏看 Y */
        function laneRefs(vertical) {
            const activeRefs = (state.all().flyingElements || [])
                .filter(el => el && el.isConnected && !el.classList.contains('already-clicked')
                    && el.dataset && el.dataset.laneY != null
                    && el.dataset.verticalFlow === String(!!vertical))
                .map(el => Number(el.dataset.laneY))
                .filter(Number.isFinite);
            return _lastSpawnY.concat(activeRefs);
        }

        /** 按可用轨道均分出全部车道位置（百分比坐标） */
        function lanePositions(minY, maxY, visualH, vertical) {
            const sr = stageRect();
            const spanPx = Math.max(1, vertical ? sr.width : sr.height);
            // 数学答案卡是矮数字牌，不能沿用大字卡的间距：
            // 横屏可用高度有限时会把轨道算成 1 条，四个答案从同一位置叠着出来。
            const isMath = spawnPolicy().cardSize === 'math';
            const size = laneCardSize(visualH, vertical);
            const lanePx = isMath ? Math.max(34, size * 0.55) : Math.max(38, size * 0.8);
            const range = Math.max(0, maxY - minY);
            // 实物放不下时至少虚拟分 3 条，配合出生队列把同批泡泡在入场方向上错开。
            const lanes = utils.clamp(Math.floor(range / 100 * spanPx / lanePx), 3, 12);
            // 横屏首尾轨道直接使用合法边界：top 是卡片顶部，再取半条车道会把首行无谓下压。
            // 竖屏的 laneY 是横坐标，仍按车道居中分配。
            const edgeToEdge = !vertical;
            const out = [];
            for (let i = 0; i < lanes; i++) {
                out.push(edgeToEdge
                    ? minY + range * (lanes > 1 ? i / (lanes - 1) : 0)
                    : minY + range * ((i + 0.5) / lanes));
            }
            return { positions: out, range, lanes, laneStepPct: range / lanes };
        }

        function pickLaneY(minY, maxY, visualH, vertical) {
            const info = lanePositions(minY, maxY, visualH, vertical);
            const positions = info.positions;
            const range = info.range;
            const lanes = info.lanes;
            const refs = laneRefs(vertical);
            const gapOf = y => refs.length
                ? Math.min.apply(null, refs.map(ly => Math.abs(ly - y)))
                : Infinity;

            if (lanes <= 1) {
                return minY + Math.random() * range;
            }

            // 安全阈值：与最近出生点/屏上泡泡至少错开 0.6 条车道，保证不重叠
            const minGap = info.laneStepPct * 1.05;
            const safe = positions.filter(y => gapOf(y) >= minGap);
            if (safe.length) {
                // 安全车道里随机抽一个（不再按游标轮转），打破"从上到下依次出现"的规律感
                return safe[Math.floor(Math.random() * safe.length)];
            }
            // 窄轨道没有安全车道：按“当前最少使用 + 轮转”复用车道，而不是永远回退到 positions[0]（最左侧）。
            const counts = positions.map(y =>
                refs.reduce((n, ref) => n + (Math.abs(ref - y) < 1e-9 ? 1 : 0), 0)
            );
            const minCount = Math.min.apply(null, counts);
            const start = _laneCursor % lanes;
            let pick = start;
            let picked = false;
            for (let offset = 0; offset < lanes; offset++) {
                const i = (start + offset) % lanes;
                if (counts[i] !== minCount) continue;
                pick = i;
                picked = true;
                break;
            }
            if (!picked) pick = start;
            _laneCursor = (pick + 1) % lanes;
            return positions[pick];
        }

        /**
         * 成批补发时预先给每个泡泡分配一条不同车道。
         * 逐个调用 pickLaneY 仍可能在「已排队的泡泡还没出生」时重复选中同一条轨道，
         * 导致同一批在差不多同一位置叠着出现；这里一次性选出 count 条互不相同的车道。
         */
        function pickDistinctLaneYs(count, minY, maxY, visualH, vertical) {
            const info = lanePositions(minY, maxY, visualH, vertical);
            const positions = info.positions;
            const lanes = info.lanes;
            const n = Math.max(1, count || 1);
            if (lanes <= 1) {
                return Array.from({ length: n }, () => minY + Math.random() * info.range);
            }
            const refs = laneRefs(vertical).slice();
            // 与最近点至少错开 0.6 条车道才算安全；同一批在安全车道里随机挑互不相同的，
            // 不再按游标顺序发放，避免一整批泡泡从上到下规律排开。
            const minGap = info.laneStepPct * 1.05;
            const chosen = [];
            for (let pick = 0; pick < n; pick++) {
                const safe = positions.filter(y =>
                    !chosen.some(c => Math.abs(c - y) < 1e-9)
                    && refs.every(ref => Math.abs(ref - y) >= minGap)
                    && chosen.every(c => Math.abs(c - y) >= minGap));
                let y;
                if (safe.length) {
                    y = safe[Math.floor(Math.random() * safe.length)];
                } else {
                    // 放不下时退化为选间距最大的可用车道
                    let best = null, bestGap = -Infinity;
                    for (const cand of positions) {
                        if (chosen.some(c => Math.abs(c - cand) < 1e-9)) continue;
                        let gap = Infinity;
                        for (const ref of refs) gap = Math.min(gap, Math.abs(ref - cand));
                        for (const c of chosen) gap = Math.min(gap, Math.abs(c - cand));
                        if (gap > bestGap + 1e-9) { bestGap = gap; best = cand; }
                    }
                    y = best == null ? positions[pick % lanes] : best;
                }
                chosen.push(y);
                refs.push(y);
            }
            return chosen;
        }

        /**
         * 同一轨道附近已经有「刚出生、还没入场」的泡泡时，新泡泡排到更外侧的出生队列。
         * 竖屏沿屏幕底部向下排队，横屏沿屏幕右侧向外排队，避免同批从同一点叠着出来。
         */
        function spawnQueueIndex(laneY, vertical, size) {
            const sr = stageRect();
            const span = vertical ? sr.width : sr.height;
            const tol = Math.max(3, size / Math.max(1, span) * 100 * (vertical ? 0.9 : 1.6));
            const edge = vertical ? sr.height : sr.width;
            // 统计仍在入场半区的同轨泡泡（不只是紧贴出生点的），让队列序号逐次累加；
            // 否则每隔 300ms 只看到「上一个」，新泡泡总排在同一个外移量上仍会重叠。
            const nearEdge = vertical ? sr.top + edge * 0.62 : sr.left + edge * 0.55;
            let queued = 0;
            const list = state.all().flyingElements || [];
            for (const el of list) {
                if (!el || !el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) continue;
                if (el.dataset && el.dataset.laneY != null
                    && Math.abs(Number(el.dataset.laneY) - laneY) >= tol) continue;
                // 排队中的卡片 display:none，包围盒为 0；用记录的出生位置判断它是否仍占着队列
                const hiddenQueued = el.style.display === 'none';
                const left = hiddenQueued
                    ? sr.right + (Number(el.dataset.spawnQueuePx) || 0)
                    : el.getBoundingClientRect().left;
                const top = hiddenQueued
                    ? (Number(el.dataset.flowStartTop) || 0)
                    : el.getBoundingClientRect().top;
                if (vertical) {
                    if (top >= nearEdge) queued++;
                } else if (left >= nearEdge) {
                    queued++;
                }
            }
            return Math.min(queued, 4);
        }

        /** 相邻两个泡泡的出生间隔（毫秒）。大字卡模式留更宽间隔，横向拉开更明显 */
        function staggerGapMs() {
            return spawnPolicy().staggerMs || 300;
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
                const delayMs = i * gap;
                const timer = setTimeout(() => {
                    const idx = _staggerTimers.indexOf(timer);
                    if (idx >= 0) _staggerTimers.splice(idx, 1);
                    if (!state.get('gameActive') || state.get('paused') || !tickSpawn) {
                        _emitPending = Math.max(0, _emitPending - 1);
                        return;
                    }
                    fire();
                }, delayMs);
                _staggerTimers.push(timer);
            });
        }

        /** 清空尚未执行的错开发射（停止生成 / 换关时调用） */
        function clearStaggerQueue() {
            _staggerTimers.forEach(t => clearTimeout(t));
            _staggerTimers = [];
            _revealTimers = [];
            _emitPending = 0;
        }

        /** 取消延迟批次；已出生的节点由过期流程或清场流程各自处理。 */
        function cancelPendingSpawns() {
            if (_batchTimer) {
                clearTimeout(_batchTimer);
                _batchTimer = null;
            }
            _batchPending = false;
            clearStaggerQueue();
        }

        const PROX = config.PROXIMITY_ASSIST || {};
        // 悬停减速：播放速率 = PROX.minRate × 原速；只改 playbackRate，
        // 绝不改 animation-duration（带负 delay 的泡泡会跳到终点）。
        const PROX_HOVER_RATE = PROX.minRate || 0.3;
        const PROX_MEASURE_MS = PROX.measureIntervalMs || 50;

        // 每个泡泡的独立基准速度系数（区间内均匀分布，max/min 严格 ≤ 1.3）
        const SPEED = config.BUBBLE_SPEED || { min: 0.8771, max: 1.1402 };

        let _proxRaf = null;
        let _proxLastMeasure = 0;
        const _pointer = { x: 0, y: 0, active: false, touch: false };
        // 鼠标移动那一刻主动捕获到的唯一泡泡。鼠标静止时绝不重新捕获，
        // 因此后飘进光标范围的泡泡保持原速，屏上最多只有一个泡泡被减速。
        let _proxLockedEl = null;

        // 泡泡文字统一倍率：档位表与触控下限来自 bubble-metrics，
        // 静态布局复用同一份定义，不再反向依赖 spawn。
        const BUBBLE_TEXT_TIERS = bubbleMetrics.TEXT_TIERS;
        const MIN_TOUCH_TARGET = bubbleMetrics.MIN_TOUCH_TARGET;
        exports.BUBBLE_TEXT_TIERS = BUBBLE_TEXT_TIERS;
        exports.MIN_TOUCH_TARGET = MIN_TOUCH_TARGET;

        /** 动态模式按视口选档：横屏矮视口最容易压字，优先降档；其余保持 x2 */
        exports.dynamicBubbleTier = bubbleMetrics.dynamicTier;

        exports.applyDynamicBubbleScale = function () {
            const gs = utils.$('game-screen');
            if (!gs) return;
            gs.style.setProperty('--bubble-text-scale', String(exports.dynamicBubbleTier()));
        };

        let _scaleTimer = null;
        let _lastVerticalFlow = isVerticalFlow();
        let _needsOrientationRefill = false;
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                if (state.get('gameActive') && !state.get('paused')) exports.reflowVisible();
            }).catch(() => {});
        }
        function onViewportResize() {
            if (_scaleTimer) clearTimeout(_scaleTimer);
            const run = function () {
                exports.applyDynamicBubbleScale();
                actions.run('positionBuildHint');
                handleOrientationChange();
            };
            _scaleTimer = setTimeout(function () {
                _scaleTimer = null;
                run();
                // iPad 横竖屏切换后地址栏/安全区/舞台尺寸可能晚于首次事件，分次校正
                setTimeout(run, 180);
                setTimeout(run, 520);
            }, 120);
        }
        window.addEventListener('resize', onViewportResize);
        window.addEventListener('orientationchange', onViewportResize);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportResize);

        /** 旋转屏幕时移除旧坐标轴上的泡泡，再按新方向重新生成，避免横竖运动混在一起。 */
        function clearFlyingForOrientation() {
            const els = state.all().flyingElements || [];
            els.forEach(el => {
                if (!el || el.classList.contains('static-bubble')) return;
                if (el._needRecycleTimer) clearTimeout(el._needRecycleTimer);
                if (el.parentNode) el.parentNode.removeChild(el);
            });
            state.all().flyingElements = els.filter(el => el && el.classList.contains('static-bubble'));
        }

        function handleOrientationChange() {
            const vertical = isColumnFlow();
            const changed = vertical !== _lastVerticalFlow;
            if (changed) _lastVerticalFlow = vertical;
            if (!state.get('gameActive')) return;
            // 静态网格由 static-layout 自己重排，不使用飞行轨道。
            if (App.get('modes')?.resolveRunner?.(null, null)?.id === 'static') return;
            if (state.get('paused')) {
                // 暂停时先保留画面；继续游戏时清掉旧方向并补铺。
                if (changed) _needsOrientationRefill = true;
                return;
            }
            if (changed) {
                clearFlyingForOrientation();
                _lastSpawnY = []; _laneCursor = 0;
                _measuredVisualH = 0; _measuredVisualW = 0;
                if (tickSpawn) exports.startContinuousSpawn({ resupply: true });
            } else {
                // 同方向尺寸变化（窗口拖动/浏览器栏收起）：保留泡泡，但重新夹回安全区。
                (state.all().flyingElements || []).forEach(el => {
                    if (!el || !el.isConnected) return;
                    if (el.classList.contains('scatter-free') && !vertical) clampScatterWithinHud(el);
                    else clampFlyingWithinViewport(el, vertical);
                });
            }
        }

        /** 开局/字体就绪后重新校正现有卡片：只修固定轴，不改变飞行动画进度。 */
        exports.reflowVisible = function () {
            // 静态网格由 static-layout 负责；不能用飞行卡夹取逻辑移动它。
            if (App.get('modes')?.resolveRunner?.(null, null)?.id === 'static') return;
            const vertical = isColumnFlow();
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected) return;
                fitFlyingLabelHeight(el);
                if (vertical) clampFlyingWithinViewport(el, true);
                else clampFlyingWithinViewport(el, false);
            });
        };

        let _safeAreaObserver = null;
        let _safeAreaRaf = 0;
        /** 题面换行/槽位面板/底部开关尺寸变化后，重新计算真实可用区。 */
        function bindSafeAreaObserver() {
            if (_safeAreaObserver || typeof ResizeObserver === 'undefined') return;
            _safeAreaObserver = new ResizeObserver(() => {
                if (_safeAreaRaf) cancelAnimationFrame(_safeAreaRaf);
                _safeAreaRaf = requestAnimationFrame(() => {
                    _safeAreaRaf = 0;
                    if (!state.get('gameActive') || state.get('paused')) return;
                    exports.reflowVisible();
                });
            });
            [
                utils.$('target-display'),
                utils.$('skip-target-btn'),
                utils.$('phrase-slot-panel'),
                utils.$('order-style-switch'),
                utils.$('level-switch'),
                utils.$('mode-hint')
            ].forEach(el => { if (el) _safeAreaObserver.observe(el); });
        }

        /** 暂停期间发生过旋转：恢复前清掉旧坐标轴上的节点并重新补铺。 */
        exports.resumeAfterOrientationChange = function () {
            if (!_needsOrientationRefill) return false;
            _needsOrientationRefill = false;
            _lastVerticalFlow = isVerticalFlow();
            clearFlyingForOrientation();
            _lastSpawnY = []; _laneCursor = 0;
            _measuredVisualH = 0; _measuredVisualW = 0;
            return true;
        };

        /** 计算当前生成节奏 — 每次调度都重新读取，数量/速度调整后下一拍即生效 */
        function computeTiming() {
            const duration = config.SPEED_MAP[state.get('speedLevel')] || 10;
            const count = state.get('itemCount');
            const maxOnScreen = spawnPolicy().maxOnScreen;
            // 大字卡玩法通过自身密度上限减少同屏数量，避免叠在一起。
            let effectiveCount = maxOnScreen ? Math.min(count, maxOnScreen) : count;
            // 屏上数 ≈ effectiveCount → spawnsPerSec = count / duration
            const spawnsPerSec = utils.clamp(effectiveCount / duration, 0.5, 15);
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
            bindSafeAreaObserver(); // 题面/槽位换行后重新避让
            startProximityLoop();
            const resupply = !options || options.resupply !== false;
            // 暂停恢复(resupply=false)时保留车道历史，避免新泡泡叠在已有泡泡上
            if (resupply) { _lastSpawnY = []; _laneCursor = 0; _measuredVisualH = 0; _measuredVisualW = 0; }

            const currentSkin = () => (config.SKINS || []).find(s => s.id === state.get('currentSkin')) || config.SKINS[0];

            /** 成批补发：1 个正确 + 2~3 个干扰，落点与出生进度都随机 */
            const spawnBatchItems = (batch) => {
                const { duration } = computeTiming();
                const skin = currentSkin();
                { const __sp = resolveSkinPolicy(skin); _snowfallActive = !!__sp.downFlow; }
                const vw = window.innerWidth;
                const narrow = vw <= 600;
                // 纵向模式：轨道沿水平方向排布，可用跨度是宽度而非高度，
                // 因此安全边距与轨道间距要按 X 计算，复用同一套避让逻辑。
                const vertical = isColumnFlow();
                const bubbleTextScale = bubbleMetrics.textScale(utils.$('game-screen') || document.documentElement);
                // 英文按词拼句是紧凑横条（实测约 38px），不能沿用中文大字卡的
                // 100~155px 估算；估太高会让轨道只剩 2 条，整批泡泡挤在同一位置。
                const englishBuild = state.get('language') === 'en' && state.get('currentMode') === 'build';
                const mathMode = spawnPolicy().cardSize === 'math';
                // 数学答案是紧凑小牌（spawnFlyingOne 里字号不乘 bubble-text-scale），估算必须
                // 从第一批就是 50px 档；否则首批 visualH≈96 把横屏轨道算成 1 条，四张卡叠着出。
                const baseVisualH = englishBuild
                    ? (narrow ? 46 : 52)
                    : mathMode
                        ? (narrow ? 44 : 50)
                        : (narrow ? 80 : 100);
                const tierBump = englishBuild ? 12 : mathMode ? 0 : 55;
                const visualH = mathMode
                    ? baseVisualH
                    : laneVisualH(baseVisualH + (bubbleTextScale - 1) * tierBump);
                const track = trackRange(vertical, visualH);
                const MIN_Y = track.minY;
                const MAX_Y = Math.max(MIN_Y, track.maxY);
                // 同一批先占好互不相同的车道，再逐拍发射；避免「先排队的泡泡还没出生，
                // 后一个又选中同一条轨道」，结果几个泡泡从同一位置叠着出来。
                const batchLanes = pickDistinctLaneYs(batch.length, MIN_Y, MAX_Y, visualH, vertical);
                const emitters = batch.map((item, laneIdx) => () => {
                    const bestY = batchLanes[laneIdx];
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
                _diagnostics.batches += 1;
                const fireBatch = () => {
                    const isMath = spawnPolicy().batchDelay === 'math';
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
                if (batch && batch.length) spawnBatchItems(trimBatchForMobilePortrait(batch));
                    }, delay);
                };
                fireBatch();
            };

            /**
             * 生成一个飞行物（含 Y 位置避让 + 可见性修正）
             * @param {boolean} fromStagger true=来自开局铺底的错开队列（不受"队列忙"守卫约束）
             */
            const tick = (fromStagger) => {
                _diagnostics.ticks += 1;
                const tickAt = Date.now();
                const skip = reason => { _lastTick = { at: tickAt, reason, fromStagger: !!fromStagger }; };
                if (!state.get('gameActive') || state.get('paused')) return skip('inactive-or-paused');
                // 错开发射进行中：持续生成的本拍跳过，避免与补发/铺底撞在同一时刻叠出两个泡泡。
                // 来自错开队列自身的发射（fromStagger）不受此限，确保队列里的每一个都如期出生。
                if (!fromStagger && _emitPending > 0) return skip('emit-pending');
                // 动态拼句：正确 token 缺场时只排"随机延迟的成批补发"，不单独补正确项
                const batch = modes.pickBatch ? modes.pickBatch() : null;
                if (batch && batch.length) { skip('batch-scheduled'); scheduleBatch(); return; }
                // 拼句屏上数量封顶：成批补发会带干扰项，普通生成只在不拥挤时补
                if (state.get('currentMode') === 'build') {
                    const live = (state.all().flyingElements || []).filter(el =>
                        el && el.isConnected && !el.classList.contains('already-clicked') && !isExpiredFlying(el)).length;
                    if (live >= 8) return skip('build-live-cap');
                }
                const { duration } = computeTiming();
                const skin = currentSkin();
                { const __sp = resolveSkinPolicy(skin); _snowfallActive = !!__sp.downFlow; }
                const item = modes.pickSpawnItem();
                if (!item) return skip('no-spawn-item');
                // 手机竖屏动态：同屏达上限时跳过这一拍（目标候选永远放行，保证答案可点）
                if (!mobilePortraitHasRoom(item)) return skip('portrait-room-limit');
                const displayText = modes.getDisplayText(item);
                // 同屏同文本严格去重：按稳定显示形态比较（不用 emoji / 索引），
                // 屏上同一词最多一份。只统计仍在视口里的元素：已经飞出屏幕、只是还没到
                // animationend 被移除的旧泡泡不能再挡住正确答案补发（否则正确词消失后
                // 要等它飞完整段动画才可能重新出现，孩子会长时间无词可点）。
                // 可见性判定由 screenProbe 统一负责，与 modes 的去重口径一致。
                if (App.get('screenProbe').hasVisibleText(displayText)) return skip('visible-duplicate');

                // ===== 轨道位置（避免重叠 + 保证整个飞行物可见）=====
                // 横屏：Y 是垂直轨道；竖屏纵向：同一变量改为水平列位置，逻辑对称复用。
                const vw = window.innerWidth;
                const vertical = isColumnFlow();
                const narrow = vw <= 600;
                const policy = spawnPolicy();
                const noEmojiMode = !!policy.noEmoji;
                // 视觉高度估算（v2.8：泡泡文字统一倍率 ×2，按倍率增加轨道间距防压字）；
                // 有实测卡片高度时以实测为准，避免估算过大把轨道算窄。
                const bubbleTextScale = bubbleMetrics.textScale(utils.$('game-screen') || document.documentElement);
                // 英文按词拼句的飞行卡很矮（约 38px），若按中文大字卡估算，
                // 可用车道会被压成 1~2 条，所有词都从同一处出来。
                const englishBuild = state.get('language') === 'en' && state.get('currentMode') === 'build';
                const mathMode = policy.cardSize === 'math';
                const baseVisualH = englishBuild
                    ? (narrow ? 46 : 52)
                    : mathMode
                        ? (narrow ? 44 : 50)
                        : noEmojiMode
                            ? (narrow ? 80 : 100)
                            : (narrow ? 90 : 110);
                const tierBump = englishBuild ? 12 : mathMode ? 0 : noEmojiMode ? 55 : 50;
                const visualH = mathMode
                    ? baseVisualH
                    : laneVisualH(baseVisualH + (bubbleTextScale - 1) * tierBump);
                const track = trackRange(vertical, visualH);
                const MIN_Y = track.minY;
                const MAX_Y = Math.max(MIN_Y, track.maxY);
                const bestY = pickLaneY(MIN_Y, MAX_Y, visualH, vertical);
                _lastSpawnY.push(bestY);
                if (_lastSpawnY.length > 8) _lastSpawnY.shift();

                exports.spawnFlyingOne(item, duration, skin, bestY, visualH);
                _diagnostics.spawned += 1;
                skip('spawned');
            };

            tickSpawn = tick;
            _diagnostics.starts += 1;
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
                if (!state.get('gameActive') || state.get('paused') || !tickSpawn) {
                    _lastTick = { at: Date.now(), reason: 'scheduler-stopped-inactive', fromStagger: false };
                    return;
                }
                tickSpawn();
                scheduleNext();
            }, computeTiming().intervalMs);
        }

        /** 只读调度现场：不启动定时器、不修改队列，供超时诊断使用。 */
        exports.getDiagnostics = function () {
            return {
                ..._diagnostics,
                hasTickSpawn: !!tickSpawn,
                spawnTimerPending: !!_spawnTimer,
                batchTimerPending: !!_batchTimer,
                batchPending: _batchPending,
                emitPending: _emitPending,
                staggerTimers: _staggerTimers.length,
                revealTimers: _revealTimers.length,
                lastTick: _lastTick ? {
                    ..._lastTick,
                    ageMs: Math.max(0, Date.now() - _lastTick.at)
                } : null,
                visibilityState: typeof document === 'undefined' ? null : document.visibilityState
            };
        };

        /** 停止持续生成 */
        exports.stopContinuousSpawn = function () {
            _diagnostics.stops += 1;
            if (_spawnTimer) { clearTimeout(_spawnTimer); _spawnTimer = null; }
            cancelPendingSpawns();
            stopProximityLoop();
            resetProximityRates();
            tickSpawn = null;
        };

        // ================================================================
        //  悬停减速 — 只改动画播放速率，不参与命中判定
        // ================================================================

        /** 光标/触点位置更新（game.js 接线，桌面 mousemove，移动端 touchstart/touchmove）
         *  捕获只发生在"这次真的移动了"的时刻：鼠标停住后飘进来的泡泡不会被捕获。 */
        exports.updatePointer = function (x, y, touch) {
            _pointer.x = x;
            _pointer.y = y;
            _pointer.active = true;
            _pointer.touch = !!touch;
            _proxLockedEl = pickBubbleAt(x, y);
            if (_proxLockedEl) _proxLockedEl._hoverAssistUsed = true;
        };

        /** 光标离开或手指抬起 — 释放捕获，恢复原速 */
        exports.clearPointer = function () {
            _pointer.active = false;
            _proxLockedEl = null;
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

        /** 点是否落在泡泡可见矩形内（0 尺寸容器用下方标签的矩形） */
        function pointInsideBubble(el, x, y) {
            const r = visibleRect(el);
            return !!r && (r.width > 0 || r.height > 0)
                && x >= r.left && x <= r.right
                && y >= r.top && y <= r.bottom;
        }

        /** 鼠标移动时挑出光标下的唯一泡泡：优先当前正确 token（视觉层级最高），
         *  其余按 DOM 顺序取最上层。只在 updatePointer 里调用，静止时绝不重选。 */
        function pickBubbleAt(x, y) {
            const els = state.all().flyingElements || [];
            let fallback = null;
            for (let i = els.length - 1; i >= 0; i--) {
                const el = els[i];
                if (!el || !el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) continue;
                if (!pointInsideBubble(el, x, y)) continue;
                if (el.dataset.isNeed === 'true') return el;
                if (!fallback) fallback = el;
            }
            return fallback;
        }

        /** 当前泡泡是否正被光标捕获；回收逻辑据此避免在悬停时强制回卷。 */
        function isPointerLocked(el) {
            return !!_pointer.active && el === _proxLockedEl;
        }

        /** 目标速率：只有被捕获的泡泡会减速；它飞出光标矩形（或鼠标移开）立即还原。
         *  鼠标静止时不重新捕获，所以后飘进来的泡泡不会继承减速。 */
        function targetProximityRate(el) {
            if (!isPointerLocked(el)) return 1;
            if (!el.isConnected || el.classList.contains('already-clicked')) {
                _proxLockedEl = null;
                return 1;
            }
            if (!pointInsideBubble(el, _pointer.x, _pointer.y)) {
                _proxLockedEl = null;   // 出范围即释放，避免它绕回来时"自动"再被捕获
                return 1;
            }
            return PROX_HOVER_RATE;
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
            _proxRaf = requestAnimationFrame(stepProximity);
        }

        function stopProximityLoop() {
            if (_proxRaf != null) {
                cancelAnimationFrame(_proxRaf);
                _proxRaf = null;
            }
            _pointer.active = false;
            _proxLockedEl = null;
        }

        /** 恢复所有在飞对象为原速（暂停/结束/重开时调用） */
        function resetProximityRates() {
            _proxLockedEl = null;
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected) return;
                el._proxRate = 1;
                applyComposedRate(el);
            });
        }

        /**
         * 按固定倍率写入 playbackRate；矩形测量按 measureIntervalMs 节流，
         * 20 个飞行物时测量成本约 20 次/50ms，不在鼠标事件里做全量重排。
         */
        function stepProximity(now) {
            _proxRaf = requestAnimationFrame(stepProximity);
            if (!state.get('gameActive') || state.get('paused')) return;
            const measure = now - _proxLastMeasure >= PROX_MEASURE_MS;
            if (measure) _proxLastMeasure = now;

            const els = state.all().flyingElements || [];
            for (let i = 0; i < els.length; i++) {
                const el = els[i];
                if (!el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) continue;
                if (measure) el._proxTarget = targetProximityRate(el);
                const target = el._proxTarget == null ? 1 : el._proxTarget;
                // 不做缓动：捕获/释放时立即切换倍率，绝不触碰动画进度或布局位置。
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

            stage.addEventListener('click', (e) => {
                if (state.get('fighterMode')) return;   // 战斗机模式由导弹碰撞检测处理（已有 ±12% 容差）
                if (!state.get('gameActive') || state.get('paused')) return;
                // 点在 UI 控件上不参与容错命中
                if (e.target.closest('#target-display, #target-box, button, .replay-btn, #skin-badge, .phrase-slot-panel, #phrase-slot-panel')) return;

                const TOLERANCE = 72;   // 容错半径（px）— 移动目标 + 儿童点击精度，宁大勿小
                let best = null, bestD = Infinity;
                state.all().flyingElements.forEach(el => {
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
                    // 这次点击会被“容错命中”转成答题点击；不要再叠加空白烟花。
                    e._mcSkipBlankSparks = true;
                    const item = best._itemData || { text: best.dataset.itemText, emoji: '' };
                    _inputHandlers.click?.(best, item, best.dataset.itemText);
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
            const vertical = isColumnFlow();
            const span = vertical ? window.innerWidth : window.innerHeight;
            const D = vertical ? (window.innerHeight + 200) : (window.innerWidth + 200);   // 与 CSS 关键帧总位移一致
            els.forEach(el => {
                if (!el || !el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) return;
                const fOld = Number(el.dataset.speedFactor);
                const pct = parseFloat(el.dataset.topPct);
                if (!isFinite(fOld) || !isFinite(pct)) return;
                const dyPx = Math.abs(pct - laneY) / 100 * span;
                const band = parseFloat(el.dataset.visualH) || visualH || 120;
                if (dyPx > band * 0.8) return;   // 不同车道，允许并行/超车
                const anim = el._flyAnimation || (el.getAnimations && el.getAnimations()[0]);
                if (!anim || !isFinite(anim.currentTime)) return;
                const durMs = (Number(el.dataset.spawnDuration) || 10) * 1000;
                const p0 = utils.clamp(anim.currentTime / durMs, 0, 1);
                if (p0 >= 0.98) return;   // 对方即将出屏，无需约束
                const rect = visibleRect(el);
                const w = rect.width > 0 ? rect.width : 120;
                const bound = fOld * (1 + (w + 8) / D) / (1 - p0);
                if (bound < cap) cap = bound;
            });
            return utils.clamp(cap, SPEED.min, SPEED.max);
        }

        /**
         * 落雪皮肤的正确词不做 currentTime 回卷（会让下落位置瞬间往上跳）。
         * 等它自然到底后，移除旧词，从顶部投放一份新的正确词；屏上始终保留可点 token，
         * 也不会把已经下落的词硬拉回之前的位置。
         */
        function respawnSnowfallNeed(flying, item, duration, displayText) {
            if (!flying || !flying.isConnected || flying.classList.contains('already-clicked')) return;
            if (!state.get('gameActive') || state.get('paused')) return;
            if (state.get('currentMode') !== 'build') return;
            if (App.get('orderedRound').currentToken() !== displayText) return;

            const original = flying._itemData || item || {};
            const needItem = Object.assign({}, original, { _isBuildChar: true, _isNeed: true });
            const parsedLaneY = Number(flying.dataset.topPct);
            const laneY = isFinite(parsedLaneY) ? parsedLaneY : 50;
            const parsedVisualH = Number(flying.dataset.visualH);
            const visualH = isFinite(parsedVisualH) && parsedVisualH > 0 ? parsedVisualH : 100;
            const durSec = Number(duration) > 0 ? Number(duration) : 10;

            const configModule = App.get('config');
            const skins = (configModule && configModule.SKINS) || [];
            const skin = skins.find(s => s.id === state.get('currentSkin'))
                || skins.find(s => s.flow === 'down')
                || { id: 'snowfall', motion: 'snow-drift', flow: 'down', flying: [] };

            if (flying._needRecycleTimer) {
                clearTimeout(flying._needRecycleTimer);
                flying._needRecycleTimer = null;
            }
            const els = state.all().flyingElements || [];
            const idx = els.indexOf(flying);
            if (idx >= 0) els.splice(idx, 1);
            if (flying.parentNode) flying.parentNode.removeChild(flying);

            exports.spawnFlyingOne(needItem, durSec, skin, laneY, visualH, { startProgress: 0 });
        }

        const NEED_RECYCLE_AT = 0.65;
        const NEED_RECYCLE_RESET_AT = 0.12;

        /**
         * 正确 token 原地回收：在可见寿命 65% 处跳回 12% 继续飞（同一元素、同一 DOM 位置）。
         * 屏上始终保留一份可点，且不会产生"最新出现的那个必对"的新泡泡。
         * 定时器只负责唤醒，是否到点以动画真实进度为准；悬停越过回收点后本次飞行不再回卷。
         * 落雪主题不走此函数：避免向上回卷，改由 respawnSnowfallNeed 自然交接。
         */
        function scheduleNeedRecycle(el, displayText, bornProgress, duration) {
            const delay = Math.max(200, (NEED_RECYCLE_AT - bornProgress) * duration * 1000);
            el._needRecycleTimer = setTimeout(() => {
                el._needRecycleTimer = null;
                if (!el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) return;
                if (!state.get('gameActive') || state.get('paused')) return;
                if (state.get('currentMode') !== 'build') return;
                if (App.get('orderedRound').currentToken() !== displayText) return;
                // 悬停减速后墙钟会先于动画进度到达；这个元素不再执行会造成下跳的强制回卷。
                if (el._hoverAssistUsed) return;
                const anims = el.getAnimations ? el.getAnimations() : [];
                const a = anims[0];
                if (!a || !a.effect || !a.effect.getTiming) return;
                const d = a.effect.getTiming().duration;
                const total = (typeof d === 'number' && d > 0) ? d : duration * 1000;
                a.pause();
                a.currentTime = total * NEED_RECYCLE_RESET_AT;
                if (a.play) a.play();
                scheduleNeedRecycle(el, displayText, NEED_RECYCLE_RESET_AT, duration);
            }, delay);
        }

        function flyingBounds(el) {
            const sr = stageRect();
            const vr = el.getBoundingClientRect();
            const labelEl = el.querySelector('.flying-label');
            const lr = labelEl ? labelEl.getBoundingClientRect() : null;
            const left = lr && lr.width ? Math.min(vr.left, lr.left) : vr.left;
            const right = lr && lr.width ? Math.max(vr.right, lr.right) : vr.right;
            const top = lr && lr.height ? Math.min(vr.top, lr.top) : vr.top;
            const bottom = lr && lr.height ? Math.max(vr.bottom, lr.bottom) : vr.bottom;
            return { sr, vr, lr, left, right, top, bottom };
        }

        function offsetParentTop(el) {
            return el.offsetParent ? el.offsetParent.getBoundingClientRect().top : 0;
        }

        function offsetParentLeft(el) {
            return el.offsetParent ? el.offsetParent.getBoundingClientRect().left : 0;
        }

        /**
         * 按真实可见内容夹取位置。vertical 只处理水平方向（底部出生在屏外是动画的一部分）；
         * 横屏只处理已经进入视口的泡泡的纵向位置，不干扰从右侧入场/向左离场。
         */
        function clampFlyingWithinViewport(el, vertical) {
            if (!el || !el.isConnected || el.classList.contains('already-clicked')) return;
            // 乱形散落皮肤：保留随机落点，不强行拉回共享轨道。
            if (el.classList.contains('scatter-free')) return;
            const b = flyingBounds(el);
            if (!isFinite(b.left) || !isFinite(b.right) || b.right <= b.left) return;
            const pad = 6;

            if (vertical) {
                let dx = 0;
                const padLeft = b.sr.left + pad;
                const padRight = b.sr.right - pad;
                const tooWide = b.left < padLeft && b.right > padRight;
                if (tooWide) {
                    // 左右都越界且卡片比可用宽度更宽：居中，而不是先命中左侧 if 被推回最左。
                    const currentCenter = (b.left + b.right) / 2;
                    const stageCenter = (b.sr.left + b.sr.right) / 2;
                    dx = stageCenter - currentCenter;
                } else if (b.left < padLeft) dx = padLeft - b.left;
                else if (b.right > padRight) dx = padRight - b.right;
                if (dx) {
                    // offsetLeft 是未应用 transform 的布局坐标；b.vr.left 含飞行动画位移。
                    el.style.left = (el.offsetLeft + dx) + 'px';
                }
                if (el.classList.contains('flow-down')) updateSnowfallFlightRange(el);
                else updateVerticalFlightRange(el);
                return;
            }

            // 还在右侧屏外等待入场，或已经从左侧离场：不要把它强行拉回屏幕。
            if (b.left >= b.sr.right - 2 || b.right <= b.sr.left + 2) return;
            // 顶部只有悬浮 HUD，但关键帧仍可能把卡片向上抬约 30px；
            // 运行时夹取必须与初始轨道一样预留动画量，否则长词会被移出屏幕顶部。
            // 底部仍需避开开关，并给走路/跳跃等动画的上下偏移留出空间。
            const topLimit = b.sr.top + topSafePx() + TOP_MOTION_PAD;
            const bottomLimit = b.sr.top + b.sr.height - bottomSafePx() - 10;
            // 卡片真实高度可能超过顶部到底部控件之间的剩余空间（尤其英文长词/大字号）。
            // 此时不能继续向下推，否则会整个压到开关和提示条下面；优先保证卡片顶部
            // 不侵入题面，底部允许进入暂时不够用的区域，但下一轮字号收缩会继续降低高度。
            const minTop = topLimit;
            const maxTop = Math.max(minTop, bottomLimit - (b.bottom - b.top));
            let nextTop = utils.clamp(b.top, minTop, maxTop);
            if (Math.abs(nextTop - b.top) > 0.5) {
                // 只修正布局 top，不能把当前 translateY 再写进 top；否则下一次
                // 动画帧会在旧位移之上继续叠加，卡片会突然向上跳并穿过题面。
                el.style.top = (el.offsetTop + nextTop - b.top) + 'px';
            }
        }
        exports.clampFlyingWithinViewport = clampFlyingWithinViewport;

        /** 横屏散落皮肤只修正出生位置，不进入普通车道；飞散向量由皮肤单独约束。 */
        function clampScatterWithinHud(el) {
            if (!el || !el.isConnected || isColumnFlow()) return;
            const b = flyingBounds(el);
            if (!isFinite(b.top) || !isFinite(b.bottom) || b.bottom <= b.top) return;
            const topLimit = b.sr.top + topSafePx() + TOP_MOTION_PAD;
            const bottomLimit = b.sr.top + b.sr.height - bottomSafePx() - 8;
            const minTop = topLimit;
            const maxTop = Math.max(minTop, bottomLimit - (b.bottom - b.top));
            const nextTop = utils.clamp(b.top, minTop, maxTop);
            if (Math.abs(nextTop - b.top) > 0.5) {
                el.style.top = (el.offsetTop + nextTop - b.top) + 'px';
            }
        }
        exports.clampScatterWithinHud = clampScatterWithinHud;

        /** 矮屏 / 大字号下按可用垂直空间收缩无载体文字卡，避免卡片比游戏区还高。 */
        function fitFlyingLabelHeight(flying) {
            if (!flying || flying.classList.contains('find-card')) return;
            const label = flying.querySelector('.flying-label');
            if (!label) return;
            const sr = stageRect();
            const available = Math.max(56, sr.height - topSafePx() - bottomSafePx() - 52);
            // 先清除上一轮高度倍率，再量自然高度；宽度测高后的 CSS 不受影响。
            label.style.setProperty('--phrase-height-fit', '1');
            const natural = label.getBoundingClientRect().height;
            if (natural > available && natural > 0) {
                const fit = utils.clamp(available / natural, 0.42, 1);
                label.style.setProperty('--phrase-height-fit', fit.toFixed(3));
            }
        }

        function fitFlyingEnglishLabel(flying) {
            if (state.get('language') !== 'en') return;
            const labelEl = flying.querySelector('.flying-label');
            const visuals = App.get('visuals');
            if (!labelEl || !visuals || !visuals.fitTextToWidth) return;
            const sr = stageRect();
            // 给载体、卡片内边距和左右安全区留足空间；按最终舞台宽度而不是 window 估算。
            // 纯文字的英文口语/数字/词句没有载体，可使用更宽的单行区域。
            const withCarrier = flying.classList.contains('find-card');
            labelEl.style.whiteSpace = 'nowrap';
            // 英文按词拼句没有拼音，先切换到专用小字号再测宽，避免沿用中文大字尺寸。
            if (!withCarrier && state.get('currentMode') === 'build') {
                labelEl.classList.add('phrase-word-en');
            }
            const prop = withCarrier ? '--find-label-fit' : '--phrase-text-fit';
            const floor = withCarrier ? 0.42 : 0.45;

            if (flying.classList.contains('scatter-free')) {
                // 幽暗森林等乱形皮肤：英文单词绝不换行；按「真实内容宽度」单行缩小。
                // 通用 fitTextToWidth 在 flex 卡片上测不到子 span 的溢出，这里测量真正的文字节点。
                let contentEl = null;
                for (const child of Array.from(labelEl.children)) {
                    if (child.tagName !== 'SPAN') continue;
                    if (child.classList.contains('word-zh')) continue;
                    contentEl = child;
                    break;
                }
                if (!contentEl) contentEl = labelEl.querySelector('.word-label') || labelEl.querySelector('span');
                if (contentEl) {
                    const labelStyle = getComputedStyle(labelEl);
                    const padLeft = parseFloat(labelStyle.paddingLeft) || 0;
                    const padRight = parseFloat(labelStyle.paddingRight) || 0;
                    const availableForContent = Math.max(24, labelEl.clientWidth - padLeft - padRight);
                    visuals.fitTextToWidth(contentEl, availableForContent, {
                        floor: 0.12,
                        property: prop,
                        target: flying
                    });
                    // scrollWidth 是整数；再按真实布局宽度做一次 0.5% 收尾，消掉 1~3px 溢出。
                    const fittedScale = parseFloat(flying.style.getPropertyValue(prop)) || 1;
                    const actualContentWidth = contentEl.offsetWidth;
                    if (actualContentWidth > availableForContent + 0.5) {
                        const corrected = fittedScale * (availableForContent / actualContentWidth) * 0.995;
                        flying.style.setProperty(prop, Math.max(0.05, corrected).toFixed(3));
                    }
                    return;
                }
            }

            const available = Math.max(72, sr.width - (withCarrier ? 112 : 52));
            visuals.fitTextToWidth(labelEl, available, { floor, property: prop, target: flying });
        }

        /** 落雪主题：从顶部题面下方出生，像雪花一样向下飘，终点停在底部控件上方。 */
        function placeSnowfallStart(flying) {
            if (!flying || !flying.isConnected) return;
            const b = flyingBounds(flying);
            const visibleH = b.bottom - b.top;
            if (!(visibleH > 0)) return;
            const topLimit = b.sr.top + topSafePx() + 10;
            const baseOuterTop = offsetParentTop(flying) + (parseFloat(flying.style.top) || 0);
            const visibleOffset = b.top - baseOuterTop;
            const startTop = topLimit - offsetParentTop(flying) - visibleOffset;
            flying.style.top = startTop + 'px';
            updateSnowfallFlightRange(flying, true);
            flying.dataset.flowStartTop = String(Math.round(startTop));
        }

        /** 落雪下落距离：只走题面下沿到底部控件上沿之间的安全区。
         *  `--fly-rise` 是 CSS 动画的终点；出生后不能在飞行中重写，否则当前帧可能瞬间往上跳。
         */
        function updateSnowfallFlightRange(flying, force) {
            if (!flying || !flying.isConnected) return;
            if (!force && flying.style.getPropertyValue('--fly-rise')) return;
            const b = flyingBounds(flying);
            const visibleH = b.bottom - b.top;
            if (!(visibleH > 0)) return;
            const parsedTop = parseFloat(flying.style.top);
            const baseOuterTop = isFinite(parsedTop) ? offsetParentTop(flying) + parsedTop : b.vr.top;
            const visibleTop = baseOuterTop + (b.top - baseOuterTop);
            const bottomLimit = b.sr.top + b.sr.height - bottomSafePx() - 8;
            const fall = Math.max(24, bottomLimit - visibleH - visibleTop);
            flying.style.setProperty('--fly-rise', fall.toFixed(1) + 'px');
        }

        /** 竖屏从底部控件上方出生，避免穿过开关/提示条时长时间被遮住。 */
        function placeVerticalStart(flying) {
            if (!isVerticalFlow()) return;
            const b = flyingBounds(flying);
            const height = b.bottom - b.top;
            if (!(height > 0)) return;
            const sr = b.sr;
            const bottomControlTop = sr.top + sr.height - bottomSafePx() + 8;
            // 拼句外层是 0×0，标签通过 bottom 绝对定位到外层下方；不能直接把
            // 外层 top 再减去整个卡片高度，否则会把卡片错误地放到顶部题面附近。
            const labelBottomOffset = b.bottom - b.vr.top;
            const desiredTop = bottomControlTop - 12 - labelBottomOffset;
            const topLimitViewport = sr.top + topSafePx();
            const minOuterTop = topLimitViewport - offsetParentTop(flying) + (b.vr.top - b.top);
            const startTop = Math.max(minOuterTop, desiredTop) + (Number(flying.dataset.spawnQueuePx) || 0);
            flying.style.top = startTop + 'px';
            updateVerticalFlightRange(flying);
            // 记录原始出生位置，旋转/重排时便于诊断；不改变动画 transform。
            flying.dataset.flowStartTop = String(Math.round(startTop));
        }

        /** 只在顶部题面与底部控件之间上升，避免穿过题面后被遮住或在屏幕外不可点。 */
        function updateVerticalFlightRange(flying) {
            if (!isVerticalFlow() || !flying || !flying.isConnected) return;
            const b = flyingBounds(flying);
            if (!(b.bottom > b.top)) return;
            const parsedTop = parseFloat(flying.style.top);
            const baseOuterTop = isFinite(parsedTop)
                ? offsetParentTop(flying) + parsedTop
                : b.vr.top;
            const baseLabelTop = baseOuterTop + (b.top - b.vr.top);
            const topLimit = b.sr.top + topSafePx();
            const rise = Math.max(24, baseLabelTop - topLimit);
            flying.style.setProperty('--fly-rise', (-rise).toFixed(1) + 'px');
        }

        function centerVerticalFlying(flying, laneY) {
            if (!isColumnFlow()) return;
            if (flying.classList.contains('scatter-free')) return;
            const b = flyingBounds(flying);
            const width = b.right - b.left;
            if (width > 0) {
                const desired = b.sr.left + b.sr.width * laneY / 100;
                const minCenter = b.sr.left + width / 2 + 6;
                const maxCenter = b.sr.right - width / 2 - 6;
                // `utils.clamp` 在 min>max 时会返回 min，导致超宽卡片全压最左；改为居中。
                const center = minCenter > maxCenter
                    ? (minCenter + maxCenter) / 2
                    : utils.clamp(desired, minCenter, maxCenter);
                const currentCenter = (b.left + b.right) / 2;
                const currentLeft = b.vr.left - offsetParentLeft(flying);
                // 用整体包围盒中心计算位移：普通词卡与“零尺寸容器 + 绝对标签”
                // 的拼字卡都能保持各自的 CSS 居中关系。
                flying.style.left = (currentLeft + center - currentCenter) + 'px';
            }
            clampFlyingWithinViewport(flying, true);
        }

        /** Spawn one flying item. */
        exports.spawnFlyingOne = function (item, duration, skin, laneY, visualH, options) {
            const displayText = modes.getDisplayText(item);
            const noEmoji = modes.shouldSkipEmoji(item);
            const policy = resolveSkinPolicy(skin);
            const emoji = noEmoji
                ? ''
                : App.get('visuals').resolveCarrierEmoji(item, skin && skin.flying);

            _snowfallActive = !!policy.downFlow;
            const snowfall = _snowfallActive;

            // Scatter skins: no lanes/fly-through; CSS handles random drop/exit.
            const scatterFree = !!policy.scatter;

            const flying = document.createElement('div');
            flying.className = 'flying-item';
            if (scatterFree) {
                flying.classList.add('scatter-free');
            } else if (skin && skin.motion && !noEmoji) {
                flying.classList.add(skin.motion);
            }

            // 竖屏纵向模式：laneY 被当作「列位置(%)」使用，泡泡从底部升起。
            // 落雪主题：laneY 同样是列位置，但出生点在顶部题面下方，卡片像雪一样飘落。
            // 横屏普通皮肤保持原样：left 固定在屏外右侧，laneY 是垂直轨道。
            const vertical = isColumnFlow();
            flying.dataset.laneY = String(laneY);           // 供 pickLaneY 避让屏上泡泡
            flying.dataset.verticalFlow = String(!!vertical);
            if (!scatterFree) {
                if (snowfall) flying.classList.add('flow-down');
                else if (vertical) flying.classList.add('flow-up');
            }
            // 同轨已有未入场的泡泡时，向屏幕外侧顺延一个卡位，避免整批叠在出生点。
            const cardSize = scatterFree ? 0 : laneCardSize(visualH, vertical);
            const queued = scatterFree ? 0 : spawnQueueIndex(laneY, vertical, cardSize);
            // 排队只控制「何时露出」，不再把卡片挪到屏幕外：位置始终合法，
            // 同时只有一张露出，视觉上依次入场，不会整批叠在同一个出生点。
            const queuePx = 0;
            flying.dataset.spawnQueuePx = String(queuePx);
            if (scatterFree) {
                // 幽暗森林：出生点在屏幕上随机，不绑定共享车道；离场向量另存 CSS 变量。
                flying.style.left = (4 + Math.random() * 82).toFixed(2) + '%';
                flying.style.top = (8 + Math.random() * 76).toFixed(2) + '%';
                const angle = Math.random() * Math.PI * 2;   // 四面八方：任意角度
                const span = Math.max(window.innerWidth, window.innerHeight, 320);
                const distance = span * (0.35 + Math.random() * 0.95);
                flying.style.setProperty('--scatter-dx', (Math.cos(angle) * distance).toFixed(1) + 'px');
                // 横屏顶部 HUD 会遮挡随机字卡；保留水平飞散与旋转，不做纵向穿顶位移。
                flying.style.setProperty('--scatter-dy', (vertical ? Math.sin(angle) * distance : 0).toFixed(1) + 'px');
                flying.style.setProperty('--scatter-in-rot', ((Math.random() * 2 - 1) * 24).toFixed(1) + 'deg');
                flying.style.setProperty('--scatter-mid-rot', ((Math.random() * 2 - 1) * 12).toFixed(1) + 'deg');
                const outRotation = vertical ? (Math.random() * 2 - 1) * 720 : (Math.random() * 2 - 1) * 12;
                flying.style.setProperty('--scatter-out-rot', outRotation.toFixed(1) + 'deg');
                flying.style.setProperty('--scatter-in-scale', (0.35 + Math.random() * 0.45).toFixed(3));
                flying.style.setProperty('--scatter-out-scale', (0.15 + Math.random() * 1.1).toFixed(3));
            } else {
                flying.style.left = vertical ? (laneY + '%') : `calc(100% + ${queuePx}px)`;
                flying.style.top = snowfall ? '0%' : (vertical ? '100%' : (laneY + '%'));
            }
            // 单次生成可带寿命系数：成批补发的干扰项寿命更短，避免快速作答时泡泡堆积
            const durFactor = options && Number(options.durationFactor);
            let durSec = duration * (isFinite(durFactor) && durFactor > 0 ? durFactor : 1);
            // 飞行轨道的 animationend 负责节点回收，不能被 reduced-motion 的全局 0.01ms 规则覆盖；
            // 否则泡泡刚出生就被判为“飞完”并移除。装饰性子动画仍遵循系统减少动态效果设置。
            flying.style.setProperty('animation-duration', durSec + 's', 'important');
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
                // 数学答案是矮数字牌：绝不能沿用中文大字卡的 clamp(2.5rem,7vw,4rem) × bubble-text-scale
                // 内联字号（横屏实测 65~82px / 105~132px 高），否则横屏安全区只够 1 条轨道，
                // 四个选项被 clampFlyingWithinViewport 全压到同一 top 互相遮挡。
                // 用 vh 基准且不乘 bubble-text-scale，保证任何视口都是紧凑小牌。
                if (item && item._isMathChoice) {
                    // top 锚点对齐：label 顶部就是飞行物 top，避免 bottom:-16px 让 label
                    // 悬在外层上方 20px，被 clampFlyingWithinViewport 统一夹到同一可见 top。
                    label.style.cssText = 'position:absolute;top:0;bottom:auto;left:50%;transform:translateX(-50%);font-size:calc(clamp(1.5rem,5vh,2rem) * var(--font-scale,1));font-weight:800;color:#4B3B33;background:rgba(255,255,255,0.96);padding:3px 10px;border-radius:12px;border:2px solid #FFE6A6;box-shadow:0 5px 14px rgba(140,110,85,0.18);height:auto;min-height:36px;line-height:1.1;';
                } else {
                    label.style.cssText = 'position:absolute;bottom:var(--phrase-token-bottom,-30px);left:50%;transform:translateX(-50%);font-size:calc(var(--phrase-token-font,clamp(1.2rem,3.5vw,2rem)) * var(--font-scale) * var(--bubble-text-scale,1) * var(--phrase-text-fit,1));font-weight:800;color:#4B3B33;background:rgba(255,255,255,0.96);padding:4px 14px;border-radius:14px;border:3px solid #FFE6A6;box-shadow:0 5px 14px rgba(140,110,85,0.18);height:auto;min-height:1.6em;line-height:1.15;';
                }
                if (state.get('language') === 'en' && state.get('currentMode') === 'build') {
                    label.classList.add('phrase-word-en');
                }
                const render = App.get('render');
                if (item._isMathFraction && render.mathFractionHTML) {
                    label.classList.add('math-frac-label');
                    label.innerHTML = render.mathFractionHTML(displayText);
                } else {
                    // 学数字全是阿拉伯数字，不要标拼音（朗读仍由 item.word 给中文读法）
                    const shownPinyin = render.displayPinyin
                        ? render.displayPinyin(item) : (item.pinyin || '');
                    label.innerHTML = render.renderHanziWithPinyin(displayText, shownPinyin);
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

            const _labelEl = flying.querySelector('.flying-label');
            if (scatterFree && _labelEl) {
                // 每张文字框抽一种「乱七八糟」的形状；黑 / 白 / 多档灰阶在 CSS 里随机配对。
                const shapeIndex = Math.floor(Math.random() * SCATTER_SHAPE_COUNT);
                _labelEl.classList.add('chaos-shape-' + shapeIndex);
                const toneClasses = SCATTER_TONE_CLASSES;
                const tone = toneClasses[Math.floor(Math.random() * toneClasses.length)];
                if (tone) _labelEl.classList.add(tone);
            }
            // 皮肤可选能力：装饰飞行文字标签（核心不写皮肤特判）
            if (_labelEl && !scatterFree) {
                const _skin = (typeof currentSkinObject === 'function') ? currentSkinObject() : null;
                _skin?.flyingLabel?.decorate?.(_labelEl, { modeId: state.get('currentMode'), skinId: _skin?.id, item });
            }

            const flyId = ++state.all().globalFlyingCounter;
            flying.dataset.flyId = flyId;
            flying.dataset.topPct = laneY;
            flying.dataset.itemText = displayText;

            // 模式元数据（给碰撞/点击判断用）
            modes.applyItemMetadata(flying, item);
            flying._itemData = item;   // 保留原始 item（phrase/pair 元数据在点击容错时要用）

            // 悬停减速统一走 updatePointer → playbackRate，不再改 animation-duration：
            // 改时长会与负 animation-delay 叠加，让补出的泡泡瞬间跳到动画终点（看起来消失）。

            flying.onclick = (e) => {
                e.stopPropagation();
                if (state.get('fighterMode')) {
                    // 战斗机模式：一切点击都发射导弹，命中由子弹碰撞判定（不按鼠标位置）
                    const fighter = App.get('fighter');
                    if (fighter && typeof fighter.onFire === 'function') fighter.onFire(e);
                    return;
                }
                _inputHandlers.click?.(flying, item, displayText);
            };

            utils.$('flying-items').appendChild(flying);
            state.all().flyingElements.push(flying);

            // 旋屏竞态：卡片创建时按旧方向算好位置与 flow-up/flow-down 类，
            // 但挂载发生在 clearFlyingForOrientation 之后，会以旧方向混进新一批。
            // 方向已变则丢弃，由补铺循环按新方向重建。
            if (!scatterFree && flying.dataset.verticalFlow !== String(!!isColumnFlow())) {
                if (flying.parentNode) flying.parentNode.removeChild(flying);
                const idx = state.all().flyingElements.indexOf(flying);
                if (idx >= 0) state.all().flyingElements.splice(idx, 1);
                return;
            }

            // 必须先完成英文单行测宽，再按最终宽度居中；否则长词收缩后仍沿用旧中心，
            // 会出现一侧伸出屏幕。随后按 emoji + 标签的真实包围盒做安全区夹取。
            const rememberHeight = () => {
                const b = flyingBounds(flying);
                const h = b.bottom - b.top;
                if (h > 0) {
                    flying.dataset.measuredH = h.toFixed(1);
                    // 少量平滑：避免某张超长英文卡把后续车道数一下子压到 1
                    _measuredVisualH = _measuredVisualH > 0
                        ? (_measuredVisualH * 0.65 + h * 0.35) : h;
                }
                const w = b.right - b.left;
                if (w > 0) {
                    flying.dataset.measuredW = w.toFixed(1);
                    _measuredVisualW = _measuredVisualW > 0
                        ? (_measuredVisualW * 0.65 + w * 0.35) : w;
                }
            };
            fitFlyingEnglishLabel(flying);
            fitFlyingLabelHeight(flying);
            if (scatterFree) {
                // 保留随机落点；横屏只把卡片真实内容夹到 HUD 与底部控件之间。
                if (!vertical) clampScatterWithinHud(flying);
            } else {
                centerVerticalFlying(flying, laneY);
                if (snowfall) placeSnowfallStart(flying);
                else if (vertical) placeVerticalStart(flying);
                else clampFlyingWithinViewport(flying, false);
            }
            rememberHeight();
            // 排队卡片先按实测尺寸完成定位/测量，再暂时隐藏；到点露出时前一张已入场拉开距离。
            if (queued > 0) {
                flying.style.display = 'none';
                flying.style.animationPlayState = 'paused';
                const revealMs = Math.min(2200, queued * Math.max(420, staggerGapMs()));
                const reveal = () => {
                    const idx = _revealTimers.indexOf(reveal);
                    if (idx >= 0) _revealTimers.splice(idx, 1);
                    revealQueuedFlying(flying);
                };
                _revealTimers.push(reveal);
                setTimeout(reveal, revealMs);
            }
            // 英文/自定义字体可能在首帧后改变真实字宽；下一帧按最终排版再校正一次。
            requestAnimationFrame(() => {
                if (!flying.isConnected || flying.classList.contains('already-clicked') || flying.style.display === 'none') return;
                fitFlyingEnglishLabel(flying);
                fitFlyingLabelHeight(flying);
                if (scatterFree) {
                    if (!vertical) clampScatterWithinHud(flying);
                } else if (vertical) clampFlyingWithinViewport(flying, true);
                else clampFlyingWithinViewport(flying, false);
                rememberHeight();
            });

            flying.addEventListener('animationend', (event) => {
                // 子元素的 bloom/emoji/pulse 动画也会冒泡到这里；只有容器自身
                // 飞完轨道才能回收，否则卡片会在出生后不到 1 秒被误删。
                if (event && event.target !== flying) return;
                const stillNeeded = item && item._isNeed
                    && state.get('currentMode') === 'build'
                    && !flying.classList.contains('already-clicked')
                    && App.get('orderedRound').currentToken() === displayText;
                let skipMissed = false;
                if (stillNeeded && state.get('gameActive') && !state.get('paused')) {
                    // 落雪：自然下落到底后移除旧词，从顶部投放新词；绝不把 currentTime 回卷到更早位置。
                    if (flying.classList.contains('flow-down')) {
                        respawnSnowfallNeed(flying, item, durSec, displayText);
                        return;
                    }
                    if (flying._hoverAssistUsed) {
                        // 不把旧元素拉回 12%；走下方统一移除，并由 pickBatch 按既有缺场规则补批。
                        if (_proxLockedEl === flying) _proxLockedEl = null;
                        skipMissed = true;
                    } else {
                        // 正确 token 原地回收重飞：同一个元素、同一 DOM 位置，从右侧重新进入。
                        // 这样屏上始终有一份可点，又不会凭空产生"最新那个必对"的新泡泡。
                        const anims = flying.getAnimations ? flying.getAnimations() : [];
                        const a = anims[0];
                        if (a && a.effect && a.effect.getTiming) {
                            const d = a.effect.getTiming().duration;
                            const total = (typeof d === 'number' && d > 0) ? d : durSec * 1000;
                            // 先暂停再定位再恢复：避免 play() 把已结束的动画重置到 0（屏外）
                            a.pause();
                            a.currentTime = total * NEED_RECYCLE_RESET_AT;
                            if (a.play) a.play();
                            scheduleNeedRecycle(flying, displayText, NEED_RECYCLE_RESET_AT, durSec);
                            return;
                        }
                    }
                }
                // 已有同字副本在场 → 这是"交接"不是漏点，不记失误
                const others = (state.all().flyingElements || []).filter(el =>
                    el && el !== flying && el.isConnected
                    && !el.classList.contains('already-clicked')
                    && !isExpiredFlying(el)
                    && el.dataset.itemText === displayText
                );
                if (!skipMissed && others.length === 0) _inputHandlers.missed?.(flying, item);
                const idx = state.all().flyingElements.indexOf(flying);
                if (idx >= 0) state.all().flyingElements.splice(idx, 1);
                if (flying.parentNode) flying.parentNode.removeChild(flying);
            });

            // 正确 token 启动回收（非正确泡泡按飞行寿命自然回收）；
            // 落雪不走 currentTime 回卷，等 animationend 再从顶部交接。
            if (item && item._isNeed) {
                if (!flying.classList.contains('flow-down')) {
                    scheduleNeedRecycle(flying, displayText, bornProgress, durSec);
                }
            }
        };

        /**
         * 拼句进度推进后，后续 token 可能已经作为干扰词在屏上飞。
         * 将它提升为“当前所需词”：更新元数据并接上常驻回收，避免旧干扰词
         * 自然飞走后，补批又因同名文本短暂在屏而延迟，孩子长时间等不到词。
         */
        exports.promoteCurrentNeed = function () {
            if (state.get('currentMode') !== 'build') return;
            const needed = App.get('orderedRound').currentToken();
            if (!needed) return;
            const normalize = text => String(text == null ? '' : text).trim().toLowerCase();
            const wanted = normalize(needed);
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected || el.classList.contains('already-clicked') || isExpiredFlying(el)) return;
                if (normalize(el.dataset.itemText) !== wanted) return;
                const item = el._itemData || {};
                if (item._isNeed) return;
                item._isNeed = true;
                item._isBuildChar = true;
                el._itemData = item;
                el.dataset.isNeed = 'true';
                const animations = el.getAnimations ? el.getAnimations() : [];
                const timing = animations[0]?.effect?.getTiming?.();
                const duration = Number(timing?.duration) > 0 ? Number(timing.duration) / 1000 : 10;
                if (el._needRecycleTimer) clearTimeout(el._needRecycleTimer);
                // 落雪不做 65% → 12% 回卷；等自然到底后从顶部交接。
                if (!el.classList.contains('flow-down')) {
                    const currentMs = Number(animations[0]?.currentTime) || 0;
                    const progress = utils.clamp(currentMs / (duration * 1000), 0, 0.6);
                    scheduleNeedRecycle(el, el.dataset.itemText, progress, duration);
                }
            });
        };

        /** 清空舞台 */
        exports.clearFlyingItems = function () {
            clearStaggerQueue();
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
