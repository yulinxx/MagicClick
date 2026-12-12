// ====== static-layout.js — 静态玩法布局与交互 ======
// 两套静态呈现共用一层 #static-layer（挂在 #stage 内，绝对定位铺满舞台）：
//   static-find  ：按网格固定摆放一批泡泡，不移动；点对后整屏清空，由 game 切换下一批。
//   static-order ：顶部预设槽位，下方散落 token；支持 Pointer Events 拖拽 + 点选后点槽位。
// 判定与计分不在这里实现：点选复用 game.handleFlyingClick / modes 判定；
// 排序只在“槽位全部填满”时比较文本序列，完全一致才调用本局计分。

(function () {
    'use strict';

    App.register('staticLayout', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');

        const FIND_MIN = 4;
        const FIND_MAX = 12;
        const DRAG_THRESHOLD = 6;   // px，超过才视为拖拽，否则按点选处理

        let _layer = null;
        let _orderCtx = null;
        let _tapCtx = null;
        let _findCtx = null;
        let _drag = null;
        let _resizeTimer = null;
        let _resizeBound = false;
        let _settleTimer = null;
        let _fontsBound = false;
        const _exitTimers = new Set();

        function isActiveMode(mode) {
            const m = mode || state.get('currentMode');
            const modes = App.get('modes');
            const def = modes?.getMode?.(m);
            const runner = def && (typeof def.runner === 'function'
                ? def.runner(null, state)
                : def.runner);
            if (runner === 'static') return true;
            // 自定义整屏挂载模式即使尚未声明 runner，也由静态层接管。
            if (def && typeof def.mount === 'function') return true;
            return false;
        }
        exports.isActiveMode = isActiveMode;

        function isPairWordStatic() {
            return state.get('currentMode') === 'pair-word' && state.get('playStyle') === 'static';
        }

        function game() { return App.get('game'); }

        /** 当前皮肤：静态泡泡的无图词条要用同一套默认图标 */
        function currentSkin() {
            const config = App.get('config');
            const skins = (config && config.SKINS) || [];
            return skins.find(s => s.id === state.get('currentSkin')) || skins[0] || null;
        }

        function isBusy() {
            if (!state.get('gameActive') || state.get('paused')) return true;
            const g = game();
            return !!(g && typeof g.isLocked === 'function' && g.isLocked());
        }



        /** 统一读取泡泡文字倍率（CSS :root 的 --bubble-text-scale），供布局估算使用 */
        function bubbleTextScale() {
            const metrics = App.get('bubbleMetrics');
            return metrics ? metrics.textScale(_layer || document.documentElement) : 1;
        }

        function isVisible(el) {
            if (!el || !el.isConnected) return false;
            const cs = getComputedStyle(el);
            // fixed 元素的 offsetParent 通常为 null，不能用它判断底部浮栏是否可见。
            return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
        }

        /** 顶部实际占用：header、题面/提示、拼句槽位面板、「换一个」按钮，取最低下沿 */
        function measureTopEdge(stageRect) {
            let bottom = 0;
            const transientHint = state.get('currentMode') === 'static-find'
                && !state.get('showHintAlways');
            const hintCap = transientHint
                ? 54 + (window.innerHeight <= 520 ? 52 : 108)
                : Infinity;
            ['game-header', 'target-display', 'phrase-slot-panel', 'skip-target-btn'].forEach(id => {
                const el = utils.$(id) || (id === 'game-header' ? document.querySelector('.game-header') : null);
                if (!isVisible(el)) return;
                const r = el.getBoundingClientRect();
                if (r.height > 0) {
                    const edge = id === 'target-display' ? Math.min(r.bottom - stageRect.top, hintCap)
                        : r.bottom - stageRect.top;
                    bottom = Math.max(bottom, edge);
                }
            });
            return bottom + 12;
        }

        /** 底部实际占用：模式提示、动态/静态/级数开关、皮肤角标，取最高上沿 */
        function measureBottomEdge(stageRect, vh) {
            let edge = vh - 10;
            const bottomEls = [
                document.querySelector('.mode-hint'),
                document.querySelector('.mode-speed-bar'),
                utils.$('order-style-switch'),
                utils.$('level-switch'),
                utils.$('skin-badge')
            ];
            bottomEls.forEach(el => {
                if (!isVisible(el)) return;
                const r = el.getBoundingClientRect();
                if (r.height > 0) edge = Math.min(edge, r.top - stageRect.top - 8);
            });
            // 只保留 1px 的数学下限；真实空间不足时由降档/减干扰项兜底，不能再虚报 120px。
            return Math.max(1, edge);
        }

        /** 在给定区域内选择行列组合：复用全应用共享网格原语。 */
        function chooseGrid(n, areaW, areaH) {
            return App.get('layout').chooseGrid(n, areaW, areaH);
        }

        /** 固定点选的网格：只用 cols × rows 整矩阵，保证每行数量一致、整体对称；无整矩阵因子时回退通用网格 */
        function neatGrid(n, areaW, areaH) {
            let best = null;
            for (let cols = 1; cols <= n; cols++) {
                if (n % cols) continue;
                const rows = n / cols;
                const cellW = areaW / cols;
                const cellH = areaH / rows;
                const score = Math.min(cellW, cellH);
                if (!best || score > best.score) best = { cols, rows, cellW, cellH, score };
            }
            if (!best || best.cols === 1 || best.rows === 1) return chooseGrid(n, areaW, areaH);
            return best;
        }

        /** 文本宽度估算 → 单个泡泡/token 的文字缩放系数（下限 0.6，避免长词溢出） */
        function textFit(text, fontPx, availW, langFactor) {
            const len = Math.max(1, String(text || '').length);
            const estimate = len * Math.max(1, fontPx) * langFactor;
            return Math.min(1, Math.max(0.6, availW / estimate));
        }

        /** 统一档位表来自 bubble-metrics（x2 → 1.8 → 1.6 → 1.4），不要在布局里散落魔法数 */
        function textTiers() {
            const metrics = App.get('bubbleMetrics');
            const tiers = metrics && metrics.TEXT_TIERS;
            return Array.isArray(tiers) && tiers.length ? tiers : [2, 1.8, 1.6, 1.4];
        }

        function minTouchTarget() {
            const metrics = App.get('bubbleMetrics');
            return (metrics && metrics.MIN_TOUCH_TARGET) || 44;
        }

        function isShortViewport() {
            // 520px 覆盖常见手机横屏，以及无头浏览器约 470px 的默认内容高度。
            return window.innerHeight <= 520;
        }

        /** 用主题里“最宽/最高”的条目做确定性档位评估，避免干扰项随机导致档位跳动 */
        function pickWorstItem(items) {
            const modes = App.get('modes');
            let best = null;
            let bestScore = -1;
            (items || []).forEach(it => {
                if (!it) return;
                const text = String((modes && modes.getDisplayText) ? modes.getDisplayText(it) : it.text || '');
                const score = text.length + (it.pinyin ? it.pinyin.length * 0.6 : 0) + (it.emoji ? 1 : 0);
                if (score > bestScore) {
                    bestScore = score;
                    best = it;
                }
            });
            return best;
        }

        function bindResize() {
            if (_resizeBound) return;
            _resizeBound = true;
            window.addEventListener('resize', onResize);
            // iPad 横竖屏切换时部分浏览器先触发 orientationchange，布局可能晚一拍
            window.addEventListener('orientationchange', onResize);
            if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
        }

        function onResize() {
            if (_resizeTimer) clearTimeout(_resizeTimer);
            const run = () => { exports.relayout(); };
            _resizeTimer = setTimeout(() => {
                _resizeTimer = null;
                run();
                // 横竖屏切换后地址栏/安全区/字体回流可能晚于首次 resize，分次校正
                setTimeout(run, 180);
                setTimeout(run, 520);
            }, 120);
        }

        /** 窗口尺寸变化：只重排位置，不重建批次、不丢已放 token */
        exports.relayout = function () {
            const mode = state.get('currentMode');
            if (!isActiveMode(mode) || !_layer || !_layer.isConnected) return;
            const modeDef = App.get('modes')?.getMode?.(mode);
            if (modeDef?.layout && typeof modeDef.layout.relayout === 'function') {
                modeDef.layout.relayout({ layer: _layer, mode, relayoutFind: () => {
                    if (_findCtx) layoutFindBatch(_findCtx);
                } });
                return;
            }
            if (mode === 'static-find' && _findCtx) layoutFindBatch(_findCtx);
            else if (mode === 'static-order') {
                if (_tapCtx) fitTapBoard(_tapCtx);
                else if (_orderCtx) layoutOrderTokens(_orderCtx);
            }
        };

        /**
         * 字体（Andika）是 font-display:swap，首帧可能用回退字体测量，导致长单词换行后
         * 泡泡变高、压到提示栏。批次渲染后补跑一次幂等重排：rAF + 定时 + fonts.ready。
         */
        function scheduleSettleLayout() {
            const run = () => { _settleTimer = null; exports.relayout(); };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
            if (_settleTimer) clearTimeout(_settleTimer);
            _settleTimer = setTimeout(run, 220);
            if (document.fonts) {
                if (document.fonts.ready && typeof document.fonts.ready.then === 'function') {
                    document.fonts.ready.then(run).catch(() => {});
                }
                if (!_fontsBound && typeof document.fonts.addEventListener === 'function') {
                    _fontsBound = true;
                    document.fonts.addEventListener('loadingdone', () => exports.relayout());
                }
            }
        }

        // ================================================================
        //  生命周期
        // ================================================================

        function ensureLayer() {
            if (_layer && _layer.isConnected) return _layer;
            const stage = utils.$('stage');
            if (!stage) return null;
            _layer = document.createElement('div');
            _layer.id = 'static-layer';
            _layer.className = 'static-layer';
            _layer.addEventListener('click', onLayerClick);
            stage.appendChild(_layer);
            bindResize();
            return _layer;
        }

        function clearStaticElements() {
            const els = state.all().flyingElements || [];
            state.all().flyingElements = els.filter(el => !el.classList.contains('static-bubble'));
        }

        function clearLayerDom() {
            _drag = null;
            _orderCtx = null;
            _tapCtx = null;
            _findCtx = null;
            _exitTimers.forEach(timer => clearTimeout(timer));
            _exitTimers.clear();
            document.querySelectorAll('.static-layer-exit').forEach(el => el.remove());
            if (_layer) {
                _layer.innerHTML = '';
                _layer.classList.remove('order-en');
            }
            clearStaticElements();
            if (_settleTimer) { clearTimeout(_settleTimer); _settleTimer = null; }
        }

        /**
         * 旧批次整体降级为纯视觉层并淡出。
         * 只移除活动 id，当前题的布局与查询只访问新 #static-layer；
         * 旧层保留候选词等视觉 class，但整层禁止指针事件，不能继续作答。
         */
        function retireCurrentLayer() {
            // 空层可以直接复用，但上一模式的上下文和英文字号 class 必须复位。
            if (!_layer || !_layer.hasChildNodes()) {
                _drag = null;
                _orderCtx = null;
                _tapCtx = null;
                _findCtx = null;
                if (_layer) _layer.classList.remove('order-en');
                clearStaticElements();
                return;
            }
            const oldLayer = _layer;
            oldLayer.removeAttribute('id');
            oldLayer.classList.remove('static-layer');
            oldLayer.classList.add('static-layer-exit');
            oldLayer.setAttribute('data-exit-layer', 'true');
            oldLayer.setAttribute('aria-hidden', 'true');
            // 面板 ID 全局唯一，退场副本不能被题面/布局查询误当成活动槽位。
            oldLayer.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
            oldLayer.inert = true;
            const timer = setTimeout(() => {
                _exitTimers.delete(timer);
                oldLayer.remove();
            }, 430);
            _exitTimers.add(timer);
            _layer = null;
            _drag = null;
            _orderCtx = null;
            _tapCtx = null;
            _findCtx = null;
            clearStaticElements();
        }

        /** 立即清空当前批次（退出/重开使用；换题走 retireCurrentLayer）。 */
        exports.clear = function () {
            clearLayerDom();
        };

        /** 结束静态玩法：移除层与模式 class */
        exports.stop = function () {
            clearLayerDom();
            const gs = utils.$('game-screen');
            gs?.classList.remove('static-order-mode', 'static-find-mode', 'dialogue-mode', 'peek-mode', 'order-hint-visible');
            if (_layer && _layer.parentNode) _layer.parentNode.removeChild(_layer);
            _layer = null;
            if (_resizeTimer) { clearTimeout(_resizeTimer); _resizeTimer = null; }
            if (_resizeBound) {
                window.removeEventListener('resize', onResize);
                window.removeEventListener('orientationchange', onResize);
                if (window.visualViewport) window.visualViewport.removeEventListener('resize', onResize);
                _resizeBound = false;
            }
        };

        /** 开始一局静态玩法（由 game.startGame 调用） */
        exports.start = function () {
            if (!ensureLayer()) return;
            exports.renderBatch();
        };

        /** 重建当前批次（选新目标 / 重开 / 「换一个」后调用） */
        exports.renderBatch = function () {
            const mode = state.get('currentMode');
            if (!isActiveMode(mode)) return;
            // 换题/下一句：旧层短暂淡出，新层立即接管，避免整屏瞬间空白。
            retireCurrentLayer();
            if (!ensureLayer()) return;
            const gs = utils.$('game-screen');
            const modeDef = App.get('modes')?.getMode?.(mode);
            if (modeDef && typeof modeDef.mount === 'function') {
                gs?.classList.remove('static-order-mode', 'static-find-mode', 'dialogue-mode', 'pairword-static-mode');
                // 通用模式 class：如 peek-mode
                gs?.classList.add(mode + '-mode');
                modeDef.mount({ layer: _layer, target: state.get('currentTarget'), topic: state.get('currentTopic') });
            } else if (mode === 'dialogue') {
                gs?.classList.remove('static-order-mode', 'static-find-mode');
                gs?.classList.add('dialogue-mode');
                renderDialogueBatch();
            } else if (mode === 'pair-word') {
                gs?.classList.remove('static-order-mode', 'dialogue-mode');
                gs?.classList.add('static-find-mode');
                renderPairWordStaticBatch();
            } else if (mode === 'static-order') {
                gs?.classList.remove('static-find-mode', 'dialogue-mode');
                gs?.classList.add('static-order-mode');
                const staticModes = App.get('staticModes');
                if (staticModes && staticModes.isTapStyle && staticModes.isTapStyle()) renderTapBatch();
                else renderOrderBatch();
            } else {
                gs?.classList.remove('static-order-mode', 'dialogue-mode');
                gs?.classList.add('static-find-mode');
                renderFindBatch();
            }

            // 皮肤页面装饰：各皮肤自行决定渲染/清理（核心不做皮肤/模式特判）
            const _skinId = state.get('currentSkin');
            (App.get('config')?.SKINS || []).forEach(s => {
                s?.pageDecor?.sync?.({ skinId: _skinId, modeId: mode });
            });
        };

        // ================================================================
        //  静态点选：固定泡泡
        // ================================================================

        function isVerticalPortrait() {
            return typeof window !== 'undefined' && App.get('layout').isPortrait(window);
        }

        /** 当前舞台中可放泡泡的区域（与 layoutFindBatch 的测量口径一致） */
        function findArea() {
            const stageRect = utils.$('stage').getBoundingClientRect();
            const top = measureTopEdge(stageRect);
            const bottom = measureBottomEdge(stageRect, stageRect.height);
            return { width: Math.max(120, stageRect.width - 20), height: Math.max(1, bottom - top) };
        }

        /**
         * 按页面大小决定本批泡泡数：只从 cols × rows 整矩阵中选，且离设置值最近；
         * 页面放不下整矩阵时，改选单格最大的那一种，保证泡泡不挤压。
         */
        function pickMatrixCount(requested, area) {
            const minTouch = minTouchTarget();
            const options = [];
            for (let cols = 2; cols <= FIND_MAX; cols++) {
                for (let rows = 2; cols * rows <= FIND_MAX; rows++) {
                    const n = cols * rows;
                    if (n < FIND_MIN) continue;
                    const size = Math.min((area.width / cols) * 0.86, (area.height / rows) * 0.58);
                    options.push({ n, size, fits: size >= minTouch });
                }
            }
            const fitting = options.filter(o => o.fits);
            if (fitting.length) {
                fitting.sort((a, b) => Math.abs(a.n - requested) - Math.abs(b.n - requested)
                    || (b.n >= requested) - (a.n >= requested)
                    || b.size - a.size);
                return fitting[0].n;
            }
            options.sort((a, b) => b.size - a.size);
            return options[0].n;
        }

        function batchCount(area) {
            const raw = Number(state.get('itemCount')) || FIND_MIN;
            let count = utils.clamp(Math.round(raw), FIND_MIN, FIND_MAX);
            const topic = state.get('currentTopic') || {};
            // 竖屏学词语静态点选：六个完整网格比五个 + 半行更对称；仅在缺项时补到 6。
            if (isVerticalPortrait()
                && state.get('currentMode') === 'static-find'
                && topic.id === 'zh-words'
                && count < 6) count = 6;
            return pickMatrixCount(count, area);
        }

        function createFindBubble(item) {
            const modes = App.get('modes');
            const render = App.get('render');
            const visuals = App.get('visuals');
            const displayText = modes.getDisplayText(item);

            const el = document.createElement('div');
            el.className = 'static-bubble';
            el.dataset.itemText = displayText;

            // 幽暗森林：静态点选球与动态散落球共用随机形状 / 黑白灰，不只改颜色。
            if ((currentSkin() || {}).scatter === true) {
                const spawn = App.get('spawn');
                const shapeCount = Number(spawn && spawn.SCATTER_SHAPE_COUNT) || 14;
                const shapeIndex = Math.floor(Math.random() * shapeCount);
                el.classList.add('chaos-shape-' + shapeIndex);
                const tones = (spawn && spawn.SCATTER_TONE_CLASSES) || ['', 'chaos-inverted'];
                const tone = tones[Math.floor(Math.random() * tones.length)];
                if (tone) el.classList.add(tone);
            }

            const emoji = modes.shouldSkipEmoji(item)
                ? ''
                : visuals.resolveCarrierEmoji(item, (currentSkin() || {}).flying);
            if (emoji) {
                const emojiEl = document.createElement('span');
                emojiEl.className = 'static-bubble-emoji';
                const carrier = visuals.renderCarrier(emoji);
                if (carrier) emojiEl.innerHTML = carrier;
                else emojiEl.textContent = emoji;
                el.appendChild(emojiEl);
            }

            const label = document.createElement('span');
            label.className = 'static-bubble-text';
            // v3.0：统一走 bubbleLabelHTML（英文单词带中文释义 / 中文拼音受设置控制）
            if (render.bubbleLabelHTML) {
                label.innerHTML = render.bubbleLabelHTML(item, displayText);
            } else if (state.get('language') === 'zh' && item.pinyin
                && !(state.get('currentTopic') && state.get('currentTopic').id === 'zh-numbers')) {
                label.innerHTML = render.renderHanziWithPinyin(displayText, item.pinyin);
            } else {
                label.textContent = displayText;
            }
            // 英文单词：强制单行 + 测量收缩（applyFindMetrics 里写 --bubble-text-fit）
            if (state.get('language') === 'en') label.classList.add('static-bubble-text--en');
            el.appendChild(label);
            el._itemData = item;   // 供游戏内即时刷新辅助标签（中文释义/拼音）使用

            el.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isBusy()) return;
                // 命中后的换题由 game 统一调度；这里绝不立即清空其余泡泡。
                game().handleFlyingClick(el, item, displayText);
                // 点错的失败反馈统一由玩法判定对象的 handler 调用 showWrong，
                // 这样舞台层 72px 容错点击（spawn proximity）也能得到同样的反馈。
            });

            return el;
        }

        /** 静态点选点错的失败反馈：不换批、不清屏，只重播目标 */
        function showWrong(el) {
            const utilsGame = App.get('utilsGame');
            const effects = App.get('effects');
            const audio = App.get('audio');
            const g = game();
            utilsGame.awardWrong();
            state.set('targetSpawnMiss', 1);
            effects.showFail(el);
            audio.playSound('fail');
            if (el && el.classList) {
                el.classList.add('wrong');
                setTimeout(() => el.classList.remove('wrong'), 420);
            }
            if (g && typeof g.runWhenActive === 'function') g.runWhenActive(g.replayTarget, 550);
        }
        exports.showWrong = showWrong;

        /** 应用单个泡泡的尺寸/文字缩放：tier 来自统一档位表 */
        function applyFindMetrics(el, size, cellW, tier) {
            const text = el.dataset.itemText || '';
            const scale = tier || bubbleTextScale();

            el.style.setProperty('--bubble-size', Math.round(size) + 'px');
            el.style.minWidth = Math.round(size) + 'px';
            el.style.minHeight = Math.round(size) + 'px';
            el.style.maxWidth = Math.round(Math.max(64, cellW * 0.94)) + 'px';

            const label = el.querySelector('.static-bubble-text--en');
            if (label) {
                // 英文单词：强制单行 → 渲染后测真实宽度 → 写入 --bubble-text-fit（下限 0.5）。
                // 必须在 --bubble-size / max-width 就位后再测，否则可用宽度不是最终值。
                const visuals = App.get('visuals');
                const fit = visuals && visuals.fitTextToWidth
                    ? visuals.fitTextToWidth(label, Math.max(44, cellW * 0.94 - 28), { floor: 0.42, property: '--bubble-text-fit', target: el })
                    : 1;
                el.dataset.textFit = fit.toFixed(3);
                return;
            }

            // 中文 / 拼音路径沿用原有估算：汉字是方块字，ruby 两行排版不参与单行收缩
            const fontScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
            const fontPx = size * 0.38 * scale * fontScale;
            const avail = Math.max(44, cellW * 0.9 - 24);
            const langFactor = state.get('language') === 'en' ? 0.6 : 0.95;
            const fit = textFit(text, fontPx, avail, langFactor);
            el.style.setProperty('--bubble-text-fit', fit.toFixed(3));
        }

        /** 泡泡实际占宽：offsetWidth 不含溢出文字，英文单词到缩放下限时需按 scrollWidth 计入 */
        function bubbleWidth(el) {
            return Math.max(el.offsetWidth, el.scrollWidth || 0);
        }

        /** 重新计算整批固定泡泡的位置与文字档位（resize 时复用同一批 DOM） */
        function layoutFindBatch(ctx) {
            const els = ctx.els;
            if (!els.length) return;

            const stageRect = utils.$('stage').getBoundingClientRect();
            const vw = stageRect.width;
            const vh = stageRect.height;
            const areaLeft = 10;
            const areaWidth = Math.max(120, vw - 20);
            const areaTop = measureTopEdge(stageRect);
            const areaBottom = measureBottomEdge(stageRect, vh);
            // 不能给 areaHeight 设 120px 下限：矮屏实际可用高度可能不足 100px，
            // 虚增高度会让整行按错误中心摆放，直接压到下方提示条。
            const areaHeight = Math.max(1, areaBottom - areaTop);
            const tiers = textTiers();
            const lowest = tiers[tiers.length - 1];
            const minTouch = minTouchTarget();
            // resize 重排时先恢复所有泡泡可见，再重新做档位评估
            els.forEach(el => { el.style.display = ''; });

            // 用主题里最宽/最高的条目做确定性评估（同一视口 + 同一主题 → 同一档位）
            const worst = pickWorstItem(ctx.topicItems || ctx.items);
            let temp = null;
            if (worst) {
                temp = createFindBubble(worst);
                temp.style.visibility = 'hidden';
                temp.style.left = '-9999px';
                temp.style.top = '-9999px';
                _layer.appendChild(temp);
            }

            let chosen = null;
            let finalGrid = null;
            let finalSize = 0;
            let finalEls = els;

            for (let i = 0; i < tiers.length; i++) {
                const tier = tiers[i];
                _layer.style.setProperty('--bubble-text-scale', String(tier));
                const grid = neatGrid(els.length, areaWidth, areaHeight);
                const size = utils.clamp(Math.min(grid.cellW * 0.86, grid.cellH * 0.58), minTouch, 140);
                els.forEach(el => applyFindMetrics(el, size, grid.cellW, tier));
                if (temp) applyFindMetrics(temp, size, grid.cellW, tier);

                let maxW = 0;
                let maxH = 0;
                const measure = temp ? els.concat([temp]) : els;
                measure.forEach(el => {
                    maxW = Math.max(maxW, bubbleWidth(el));
                    maxH = Math.max(maxH, el.offsetHeight);
                });
                if (maxW <= grid.cellW * 0.96 && maxH <= grid.cellH * 0.96) {
                    chosen = tier;
                    finalGrid = grid;
                    finalSize = size;
                    break;
                }
            }

            // 最低档仍放不下：先缩尺寸（等效继续降档），再减少同时显示的泡泡数量（目标必留）
            if (chosen === null) {
                chosen = lowest;
                _layer.style.setProperty('--bubble-text-scale', String(lowest));
                let grid = neatGrid(els.length, areaWidth, areaHeight);
                let size = utils.clamp(Math.min(grid.cellW * 0.86, grid.cellH * 0.58), minTouch, 140);
                let fitted = false;

                for (let iter = 0; iter < 4; iter++) {
                    els.forEach(el => applyFindMetrics(el, size, grid.cellW, lowest));
                    if (temp) applyFindMetrics(temp, size, grid.cellW, lowest);
                    let maxW = 0;
                    let maxH = 0;
                    const measure = temp ? els.concat([temp]) : els;
                    measure.forEach(el => {
                        maxW = Math.max(maxW, bubbleWidth(el));
                        maxH = Math.max(maxH, el.offsetHeight);
                    });
                    if (maxW <= grid.cellW * 0.96 && maxH <= grid.cellH * 0.96) {
                        fitted = true;
                        break;
                    }
                    const factor = Math.min(
                        grid.cellW * 0.96 / Math.max(1, maxW),
                        grid.cellH * 0.96 / Math.max(1, maxH),
                        0.94
                    );
                    const next = Math.max(minTouch, Math.floor(size * factor));
                    if (next >= size) break;
                    size = next;
                }

                if (!fitted) {
                    // 保目标，逐步减少同屏泡泡数（不低于 4 个），规则不变
                    const target = state.get('currentTarget');
                    const targetIdx = ctx.items.indexOf(target);
                    const targetEl = els[targetIdx >= 0 ? targetIdx : 0];
                    const others = els.filter(el => el !== targetEl);
                    for (let total = els.length - 1; total >= 4; total--) {
                        const subset = [targetEl].concat(others.slice(0, total - 1));
                        els.forEach(el => { el.style.display = subset.indexOf(el) >= 0 ? '' : 'none'; });
                        const g = neatGrid(subset.length, areaWidth, areaHeight);
                        let s = utils.clamp(Math.min(g.cellW * 0.86, g.cellH * 0.58), minTouch, 140);
                        for (let iter = 0; iter < 3; iter++) {
                            subset.forEach(el => applyFindMetrics(el, s, g.cellW, lowest));
                            if (temp) applyFindMetrics(temp, s, g.cellW, lowest);
                            let mw = 0;
                            let mh = 0;
                            const measure = temp ? subset.concat([temp]) : subset;
                            measure.forEach(el => {
                                mw = Math.max(mw, bubbleWidth(el));
                                mh = Math.max(mh, el.offsetHeight);
                            });
                            if (mw <= g.cellW * 0.96 && mh <= g.cellH * 0.96) {
                                fitted = true;
                                break;
                            }
                            const f = Math.min(g.cellW * 0.96 / Math.max(1, mw), g.cellH * 0.96 / Math.max(1, mh), 0.94);
                            const ns = Math.max(minTouch, Math.floor(s * f));
                            if (ns >= s) break;
                            s = ns;
                        }
                        if (fitted) {
                            finalEls = subset;
                            finalGrid = g;
                            finalSize = s;
                            break;
                        }
                    }
                    if (!fitted) {
                        finalEls = els;
                        finalGrid = grid;
                        finalSize = size;
                    }
                } else {
                    finalEls = els;
                    finalGrid = grid;
                    finalSize = size;
                }
            }

            if (temp) temp.remove();
            els.forEach(el => { el.style.display = finalEls.indexOf(el) >= 0 ? '' : 'none'; });

            const totalRows = Math.max(1, Math.ceil(finalEls.length / finalGrid.cols));
            const lastRowIndex = totalRows - 1;
            const lastRowCount = Math.max(1, finalEls.length - lastRowIndex * finalGrid.cols);
            finalEls.forEach((el, i) => {
                const col = i % finalGrid.cols;
                const row = Math.floor(i / finalGrid.cols);
                // 末行不足时水平居中，避免 n=3/4/5 等批次只在左侧留空。
                const lastRowOffset = row === lastRowIndex && lastRowCount < finalGrid.cols
                    ? (finalGrid.cols - lastRowCount) / 2
                    : 0;
                let cx = areaLeft + finalGrid.cellW * (col + 0.5 + lastRowOffset);
                let cy = areaTop + finalGrid.cellH * (row + 0.5);
                // 实测卡片尺寸：既用于安全区夹边，也用于算格内余量
                const w = Math.max(el.offsetWidth, el.scrollWidth || 0);
                const h = el.offsetHeight || 0;
                // 固定点选一律严格对称：泡泡居于格子中心，不做随机微抖。
                // transform: translate(-50%,-50%) 的中心定位不会自动按真实卡片尺寸夹边；
                // 长词/拼音/大字号时按实测宽高修正，确保整张卡片在舞台安全区内。
                cx = utils.clamp(cx, w / 2 + 4, vw - w / 2 - 4);
                cy = utils.clamp(cy, areaTop + h / 2, areaBottom - h / 2);
                el.style.left = cx + 'px';
                el.style.top = cy + 'px';
            });

            ctx.tier = chosen;
            ctx.size = finalSize;
            ctx.visibleEls = finalEls;
            ctx.grid = finalGrid;
        }

        /** 英语对话：整屏面板由 dialogue 内核渲染（A 的题面 + B 的候选项）。 */
        function renderDialogueBatch() {
            const dialogue = App.get('dialogue');
            const target = state.get('currentTarget');
            const topic = state.get('currentTopic');
            if (!dialogue || typeof dialogue.renderInto !== 'function' || !target || !topic || !_layer) return;
            dialogue.renderInto(_layer, target, topic);
        }

        /** 拼词语静态：固定铺出一个正确部分 + 已排除歧义的干扰项。 */
        function renderPairWordStaticBatch() {
            const modes = App.get('modes');
            const items = (modes && typeof modes.pickBatch === 'function' ? modes.pickBatch() : null) || [];
            if (!items.length || !_layer) return;
            const topic = state.get('currentTopic') || {};
            const ctx = { items, els: [], topicItems: (topic.items || []).slice() };
            _findCtx = ctx;
            items.forEach(item => {
                const el = createFindBubble(item);
                _layer.appendChild(el);
                ctx.els.push(el);
                state.all().flyingElements.push(el);
            });
            layoutFindBatch(ctx);
            scheduleSettleLayout();
        }

        /** 拼词语选中一个中间部分后：仅在原位补入下一个待选答案，其余卡片不动。 */
        exports.refreshPairWordChoices = function (hitElement) {
            if (!isPairWordStatic() || !_findCtx || !_layer) return;
            const queue = state.get('pairWordAnswerQueue') || [];
            const picked = state.get('pairWordPicked') || 0;
            const need = queue[picked];
            if (!need || !need.text) return;

            // 命中卡已被 popOutFlying 提到舞台层，但仍保留在原 ctx.els 中。
            const index = hitElement ? _findCtx.els.indexOf(hitElement) : -1;
            const old = index >= 0 ? _findCtx.els[index] : null;
            const item = { text: need.text, pinyin: need.pinyin || '', _isPairChar: true, _isAnswer: true };
            const el = createFindBubble(item);
            el.dataset.isAnswer = 'true';
            if (old) {
                el.style.left = old.style.left;
                el.style.top = old.style.top;
                el.style.setProperty('--bubble-size', old.style.getPropertyValue('--bubble-size'));
                el.style.minWidth = old.style.minWidth;
                el.style.minHeight = old.style.minHeight;
                el.style.maxWidth = old.style.maxWidth;
                _layer.appendChild(el);
                _findCtx.els[index] = el;
                state.all().flyingElements.push(el);
                // 先按现有网格测量新答案，再恢复原坐标，避免补位引发整批重排。
                applyFindMetrics(el, _findCtx.size || 80, _findCtx.grid?.cellW || 160, _findCtx.tier);
                el.style.left = old.style.left;
                el.style.top = old.style.top;
            } else {
                _layer.appendChild(el);
                _findCtx.els.push(el);
                state.all().flyingElements.push(el);
                layoutFindBatch(_findCtx);
            }
        };

        function renderFindBatch() {
            const target = state.get('currentTarget');
            const topic = state.get('currentTopic');
            if (!target || !topic) return;

            const count = batchCount(findArea());
            // 每批必含当前目标；其余为同主题干扰项
            const items = [target];
            const pool = (topic.items || []).filter(it => it !== target && it.text !== target.text);
            utils.shuffle(pool);
            while (items.length < count && pool.length) items.push(pool.pop());
            utils.shuffle(items);

            const ctx = { items, els: [], topicItems: (topic.items || []).slice() };
            _findCtx = ctx;
            items.forEach(item => {
                const el = createFindBubble(item);
                _layer.appendChild(el);
                ctx.els.push(el);
                state.all().flyingElements.push(el);
            });
            layoutFindBatch(ctx);
            scheduleSettleLayout();
        }

        // ================================================================
        //  静态拖拽排序：槽位 + token
        // ================================================================

        /**
         * 古诗面板头部：标题/作者 + 已锁定诗句（只读展示，不参与交互）。
         * 已完成的句子来自 staticModes 的 lineIdx，重排/暂停/换句都不会丢。
         */
        function appendPoemHeader(panel, data) {
            if (!panel || !data || !data.isPoem) return;
            const head = document.createElement('div');
            head.className = 'poem-head';
            head.textContent = '《' + data.title + '》' + (data.author ? ' · ' + data.author : '');
            panel.appendChild(head);
            if (data.lineIdx > 0) {
                const done = document.createElement('div');
                done.className = 'poem-done-lines';
                const upto = Math.min(data.lineIdx, data.lines.length);
                for (let i = 0; i < upto; i++) {
                    const row = document.createElement('div');
                    row.className = 'poem-done-line';
                    row.textContent = data.lines[i].text;
                    const tick = document.createElement('span');
                    tick.className = 'poem-done-tick';
                    tick.textContent = ' ✓';
                    row.appendChild(tick);
                    done.appendChild(row);
                }
                panel.appendChild(done);
            }
        }

        function renderOrderBatch() {
            const target = state.get('currentTarget');
            const staticModes = App.get('staticModes');
            const data = staticModes && staticModes.getOrderData ? staticModes.getOrderData() : null;
            if (!target || !data || !data.expected || data.expected.length === 0) return;

            const expectedTexts = data.expected.map(t => String(t));
            const english = state.get('language') === 'en';
            // 英文按词成句：候选词卡与动态飞行词共用同一字号基线
            if (_layer) _layer.classList.toggle('order-en', english);

            // ---- token 层（先建 token，才能按真实文字宽度决定槽位大小）----
            const panel = document.createElement('div');
            panel.className = 'static-order-panel' + (isShortViewport() ? ' short-screen' : '');
            if (english) panel.classList.add('order-panel-en');
            panel.id = 'static-order-panel';

            const slotsWrap = document.createElement('div');
            slotsWrap.className = 'static-order-slots';

            const tools = document.createElement('div');
            tools.className = 'static-order-tools';
            const counter = document.createElement('span');
            counter.className = 'static-order-counter';
            counter.textContent = '0/' + expectedTexts.length;
            const replay = document.createElement('button');
            replay.type = 'button';
            replay.className = 'static-replay-btn';
            replay.textContent = '🔊';
            replay.title = '再听一次';
            replay.addEventListener('click', (e) => {
                e.stopPropagation();
                const g = game();
                if (g && typeof g.replayTarget === 'function') g.replayTarget();
            });
            tools.appendChild(counter);
            tools.appendChild(replay);

            const tokenLayer = document.createElement('div');
            tokenLayer.className = 'static-order-tokens';
            _layer.appendChild(tokenLayer);

            const defs = [];
            expectedTexts.forEach((text, i) => {
                defs.push({ text, pinyin: (data.expectedPinyins || [])[i] || '', answer: true });
            });
            (data.distractors || []).forEach(d => {
                defs.push({ text: d.text, pinyin: d.pinyin || '', answer: false });
            });
            utils.shuffle(defs);

            const stageRect0 = utils.$('stage').getBoundingClientRect();
            const narrow0 = stageRect0.width <= 600;
            const maxTextW0 = narrow0
                ? Math.max(120, (stageRect0.width - 24) / 2 - 18)
                : Math.min(320, (stageRect0.width - 20) * 0.3);
            const baseSize = Math.max(52, Math.min(96, Math.min(stageRect0.width / 6, stageRect0.height / 8)));

            const ctx = {
                data,
                expectedTexts,
                slots: [],
                counter,
                panel,
                tokenLayer,
                slotToken: new Map(),
                tokenEls: [],
                selected: null,
                completed: false,
                lineDone: false,
                wrongChecked: false,
                layout: null
            };
            _orderCtx = ctx;

            defs.forEach(def => {
                const token = createOrderToken(def, ctx);
                applyTokenMetrics(token, baseSize, maxTextW0);
                tokenLayer.appendChild(token);
                ctx.tokenEls.push(token);
            });

            // ---- 槽位：按对应 token 的真实宽高预占位，放置时不再抖动 ----
            const baseSlotW = narrow0 ? 56 : 72;
            const baseSlotH = narrow0 ? 66 : 80;
            expectedTexts.forEach((text, i) => {
                const twin = ctx.tokenEls.find(t => t.dataset.text === text);
                const minW = twin ? Math.max(baseSlotW, Math.round(twin.offsetWidth) + 14) : baseSlotW;
                const minH = twin ? Math.max(baseSlotH, Math.round(twin.offsetHeight) + 10) : baseSlotH;
                const slot = document.createElement('div');
                slot.className = 'static-slot';
                slot.dataset.index = String(i);
                slot.style.minWidth = minW + 'px';
                slot.style.minHeight = minH + 'px';
                slot.setAttribute('role', 'button');
                slot.setAttribute('tabindex', '0');
                slot.setAttribute('aria-label', '第 ' + (i + 1) + ' 个位置');
                const order = document.createElement('span');
                order.className = 'slot-order';
                order.textContent = String(i + 1);
                slot.appendChild(order);
                slot.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onSlotClick(slot);
                });
                slot.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSlotClick(slot);
                    }
                });
                slotsWrap.appendChild(slot);
                ctx.slots.push(slot);
            });
            appendPoemHeader(panel, data);
            panel.appendChild(slotsWrap);
            panel.appendChild(tools);
            _layer.appendChild(panel);

            layoutOrderTokens(ctx);
            updateCounter(ctx);
            scheduleSettleLayout();
        }

        // ================================================================
        //  静态点击拼句：固定泡泡，按句子顺序依次点击
        //  判定与数据构建复用 staticModes.getOrderData（与拖拽同源）；
        //  计分 / 庆祝 / 朗读 / 换题复用 finishSequence。
        // ================================================================

        /** 点击拼句档位：矮视口取最低档，其余取 x2（与静态拖拽共用统一档位表） */
        function tapTier() {
            const tiers = textTiers();
            return isShortViewport() ? tiers[tiers.length - 1] : tiers[0];
        }

        function applyTapScale() {
            if (!_layer) return;
            _layer.style.setProperty('--bubble-text-scale', String(tapTier()));
        }

        /** 点击拼句：所有泡泡是否都完整落在泡泡区内（不溢出、不压面板） */
        function tapBoardFits(ctx) {
            if (!ctx || !ctx.board || !ctx.tokens) return true;
            const b = ctx.board.getBoundingClientRect();
            const minTouch = minTouchTarget();
            return ctx.tokens.every(t => {
                if (t._used || !t.isConnected) return true;
                const r = t.getBoundingClientRect();
                return r.width >= minTouch - 0.5 && r.height >= 36
                    && r.left >= b.left - 1 && r.right <= b.right + 1
                    && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
            });
        }

        /** 点击拼句自动降档：从当前档位起只降不升（避免点中后剩余泡泡突然变大） */
        function settleTapTier(ctx) {
            if (!ctx || !ctx.board || !ctx.board.isConnected || !ctx.tokens || !ctx.tokens.length) return;
            const tiers = textTiers();
            let start = tiers.indexOf(ctx.tier);
            if (start < 0) start = 0;
            for (let i = start; i < tiers.length; i++) {
                const tier = tiers[i];
                _layer.style.setProperty('--bubble-text-scale', String(tier));
                ctx.tokens.forEach(t => {
                    if (t._used) return;
                    applyTokenMetrics(t, ctx.trialSize, ctx.maxTextW, tier, ctx.short);
                });
                layoutTapBoard(ctx);
                if (tapBoardFits(ctx)) {
                    ctx.tier = tier;
                    return;
                }
            }
            ctx.tier = tiers[tiers.length - 1];
        }

        /**
         * 按降档后的最终 token 尺寸回收槽位占位（不改变已放槽的 token）。
         * 长句（如 7 言诗）在窄屏上若沿用 token 宽度，槽位会换行成 2~3 行，
         * 把候选字池挤出屏幕/压到底部开关下面。这里优先把槽位压成一行：
         * 按槽数均分面板可用宽度，窄槽同步缩小内边距与字号。
         */
        function resizeTapSlots(ctx) {
            if (!ctx || !ctx.slots || !ctx.tokens) return;
            const baseW = ctx.baseSlotW || 48;
            const baseH = ctx.baseSlotH || 52;
            const short = isShortViewport();
            const wrap = ctx.slots[0] && ctx.slots[0].parentElement;
            const n = ctx.slots.length;
            // 面板内容宽：优先用 slots 容器自身宽度（块级/flex 子项可能收缩），
            // 回退到面板宽减去左右 padding。
            let avail = 0;
            if (wrap) avail = wrap.clientWidth;
            const panel = ctx.panel;
            if ((!avail || avail < 40) && panel) {
                const cs = getComputedStyle(panel);
                avail = panel.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
            }
            const gap = 6;
            const perSlot = n > 0 && avail > 0 ? (avail - gap * (n - 1)) / n : Infinity;
            const english = state.get('language') === 'en';
            // 英文按词成句：尽量让整句槽位保持一行，长词通过字号收缩适应；
            // 中文长句仍沿用原有“过窄则允许换行”的规则。
            const forceSingleRow = english ? perSlot >= 34 : perSlot >= 30;
            const compact = english || perSlot <= 52;
            panel.classList.toggle('order-panel-en', english);
            if (panel) {
                panel.classList.toggle('slots-compact', compact);
                panel.classList.toggle('short-screen', short);
            }
            if (ctx.board) ctx.board.classList.toggle('tap-compact', compact || short);
            ctx.slots.forEach((slot, i) => {
                const text = ctx.expectedTexts[i];
                const twin = ctx.tokens.find(t => t.dataset.text === text && !t._used);
                const twinW = twin ? Math.round(twin.offsetWidth) + 12 : baseW;
                const wantW = Math.max(baseW, twinW);
                if (forceSingleRow && isFinite(perSlot)) {
                    // 英文槽位按整行均分，避免 bathroom 等长词独占一行；
                    // 中文仍按“内容需要”和可用宽度取较小值。
                    const basis = english
                        ? Math.max(30, Math.floor(perSlot))
                        : Math.max(26, Math.min(wantW, Math.floor(perSlot)));
                    slot.style.minWidth = basis + 'px';
                    // 长句按可用宽度压缩；短句保持内容宽度，避免一两个字被拉成整条宽。
                    slot.style.flex = english ? `1 1 ${basis}px` : `0 1 ${basis}px`;
                    slot.style.maxWidth = english ? `${basis + 1}px` : '100%';
                } else {
                    slot.style.minWidth = wantW + 'px';
                    slot.style.flex = '';
                }
                // compact 时不能再写 66/80px 的内联高度，否则 CSS 收紧无效；
                // 48px 仍大于儿童点按建议的 44px，且足够显示汉字与拼音。
                if (short) {
                    slot.style.minHeight = '46px';
                } else if (compact) {
                    slot.style.minHeight = '48px';
                } else if (twin) {
                    slot.style.minHeight = Math.max(baseH, Math.round(twin.offsetHeight) + 8) + 'px';
                }
            });
        }

        /** 降档 → 收紧槽位 → 重排；极端小屏仍放不下时移除可选干扰项，保证答案可点 */
        function fitTapBoard(ctx) {
            if (!ctx || ctx.completed || ctx.lineDone) return;
            // 候选区高度取决于常显题面高度；先按高度预算重测题面，再收紧槽位/选档，
            // 避免窄屏大字号时题面把两行 token 顶出屏幕。
            const gameApi = App.get('game');
            if (gameApi && typeof gameApi.fitTargetText === 'function') gameApi.fitTargetText();
            // 先按槽数收紧面板，再判断文字档位；否则初始 66/80px 槽高会白白触发最低档。
            resizeTapSlots(ctx);
            settleTapTier(ctx);
            resizeTapSlots(ctx);
            layoutTapBoard(ctx);

            // 长词 / 窄屏：不先丢题。放不下时改成“一行一个”，再尝试最低档。
            if (!tapBoardFits(ctx) && ctx.board) {
                ctx.board.classList.add('tap-board--single-column');
                settleTapTier(ctx);
                resizeTapSlots(ctx);
                layoutTapBoard(ctx);
                if (tapBoardFits(ctx)) return;
                ctx.board.classList.remove('tap-board--single-column');
            }

            if (!tapBoardFits(ctx) && !preferSixWordTokens() && ctx.tokens.some(t => t.dataset.answer === '0' && t.isConnected)) {
                ctx.tokens = ctx.tokens.filter(t => {
                    if (t.dataset.answer === '0') {
                        t.remove();
                        return false;
                    }
                    return true;
                });
                settleTapTier(ctx);
                resizeTapSlots(ctx);
                layoutTapBoard(ctx);
            }
        }

        /** 重算进度面板位置与泡泡区可用范围；resize 时只重排，不动已完成进度 */
        function layoutTapBoard(ctx) {
            if (!ctx || !ctx.board || !ctx.board.isConnected) return;
            const stage = utils.$('stage');
            if (!stage) return;
            const stageRect = stage.getBoundingClientRect();
            ctx.panel.style.top = Math.round(measureTopEdge(stageRect)) + 'px';
            const panelRect = ctx.panel.getBoundingClientRect();
            const areaTop = Math.max(panelRect.bottom - stageRect.top + 12, measureTopEdge(stageRect) + 8);
            // 极矮视口不能把区域最小高度强行抬到 120px，否则 top+bottom 会超出舞台。
            const areaBottom = measureBottomEdge(stageRect, stageRect.height);
            ctx.board.style.top = Math.round(areaTop) + 'px';
            ctx.board.style.bottom = Math.max(10, Math.round(stageRect.height - areaBottom)) + 'px';
        }

        function renderTapBatch() {
            const target = state.get('currentTarget');
            const staticModes = App.get('staticModes');
            const data = staticModes && staticModes.getOrderData ? staticModes.getOrderData() : null;
            if (!target || !data || !data.expected || !data.expected.length) return;

            const expectedTexts = data.expected.map(t => String(t));
            const english = state.get('language') === 'en';
            // 英文按词成句：候选词卡与动态飞行词共用同一字号基线
            if (_layer) _layer.classList.toggle('order-en', english);
            const stageRect = utils.$('stage').getBoundingClientRect();
            const narrow = stageRect.width <= 600;

            // ---- 进度面板：复用拖拽模式的槽位外观，但槽位不可点击（进度只能前进） ----
            const panel = document.createElement('div');
            panel.className = 'static-order-panel tap-progress-panel';
            if (english) panel.classList.add('order-panel-en');
            panel.id = 'static-tap-panel';

            const slotsWrap = document.createElement('div');
            slotsWrap.className = 'static-order-slots';

            const tools = document.createElement('div');
            tools.className = 'static-order-tools';
            const counter = document.createElement('span');
            counter.className = 'static-order-counter';
            counter.textContent = '0/' + expectedTexts.length;
            const replay = document.createElement('button');
            replay.type = 'button';
            replay.className = 'static-replay-btn';
            replay.textContent = '🔊';
            replay.title = '再听一次';
            replay.addEventListener('click', (e) => {
                e.stopPropagation();
                const g = game();
                if (g && typeof g.replayTarget === 'function') g.replayTarget();
            });
            tools.appendChild(counter);
            tools.appendChild(replay);

            const ctx = {
                data,
                expectedTexts,
                slots: [],
                counter,
                panel,
                index: 0,
                completed: false,
                lineDone: false,
                tap: true,
                tokens: [],
                tier: tapTier()
            };
            _tapCtx = ctx;

            // ---- 散落泡泡区：flex 固定摆放；点对后原位留等尺寸占位，其余泡泡不移动 ----
            const board = document.createElement('div');
            board.className = 'tap-board';
            _layer.appendChild(board);
            ctx.board = board;

            const defs = [];
            expectedTexts.forEach((text, i) => {
                defs.push({ text, pinyin: (data.expectedPinyins || [])[i] || '', answer: true });
            });
            (data.distractors || []).forEach(d => {
                defs.push({ text: d.text, pinyin: d.pinyin || '', answer: false });
            });
            utils.shuffle(defs);

            const maxTextW = narrow
                ? Math.max(120, (stageRect.width - 24) / 2 - 18)
                : Math.min(320, stageRect.width * 0.3);
            const trialSize = Math.max(52, Math.min(96, Math.min(stageRect.width / 6, stageRect.height / 8)));
            const short = isShortViewport();

            defs.forEach(def => {
                const token = createOrderToken(def, ctx, { draggable: false });
                token.classList.add('tap-token');
                applyTokenMetrics(token, trialSize, maxTextW, tapTier(), short);
                board.appendChild(token);
                ctx.tokens.push(token);
            });

            // ---- 进度槽位：按对应答案 token 预占位，移动进槽后不引起面板重排 ----
            const baseSlotW = short ? 48 : (narrow ? 56 : 72);
            const baseSlotH = short ? 46 : (narrow ? 66 : 80);
            expectedTexts.forEach((text, i) => {
                const twin = ctx.tokens.find(t => t.dataset.text === text);
                const minW = twin ? Math.max(baseSlotW, Math.round(twin.offsetWidth) + 12) : baseSlotW;
                const minH = twin ? Math.max(baseSlotH, Math.round(twin.offsetHeight) + 8) : baseSlotH;
                const slot = document.createElement('div');
                slot.className = 'static-slot tap-slot';
                slot.dataset.index = String(i);
                slot.style.minWidth = minW + 'px';
                slot.style.minHeight = minH + 'px';
                slot.setAttribute('aria-label', '第 ' + (i + 1) + ' 个');
                const order = document.createElement('span');
                order.className = 'slot-order';
                order.textContent = String(i + 1);
                slot.appendChild(order);
                slotsWrap.appendChild(slot);
                ctx.slots.push(slot);
            });

            appendPoemHeader(panel, data);
            panel.appendChild(slotsWrap);
            panel.appendChild(tools);
            _layer.appendChild(panel);

            ctx.trialSize = trialSize;
            ctx.maxTextW = maxTextW;
            ctx.short = short;
            ctx.baseSlotW = baseSlotW;
            ctx.baseSlotH = baseSlotH;
            applyTapScale();
            layoutTapBoard(ctx);
            fitTapBoard(ctx);
            updateCounter(ctx);
            scheduleSettleLayout();
        }

        /**
         * 点按一个 token：与下一个期望文本一致才推进进度；点错只反馈，不回退。
         * 唯一的重置时机是换句（game.pickNewTarget → renderTapBatch）或跳过。
         */
        function onTapToken(token, ctx) {
            if (!ctx || ctx.tap !== true || ctx.completed || ctx.lineDone) return;
            if (token._used || isBusy()) return;
            const expected = ctx.expectedTexts[ctx.index];
            if (expected == null) return;

            if (utils.sameText(token.dataset.text, expected)) {
                const slot = ctx.slots[ctx.index];
                if (!slot) return;
                // 原位留等尺寸占位：其余泡泡的位置完全不变（静态摆放）
                const box = token.getBoundingClientRect();
                const ph = document.createElement('span');
                ph.className = 'tap-placeholder';
                ph.style.width = box.width + 'px';
                ph.style.height = box.height + 'px';
                ctx.board.insertBefore(ph, token);

                token._used = true;
                token.classList.add('in-slot', 'used');
                token.setAttribute('aria-disabled', 'true');
                token.style.left = '';
                token.style.top = '';
                slot.appendChild(token);
                slot.classList.add('filled', 'correct');
                if (state.get('language') === 'en') {
                    const label = token.querySelector('.token-text');
                    if (label && App.get('visuals')?.fitTextToWidth) {
                        requestAnimationFrame(() => {
                            if (!token.isConnected) return;
                            App.get('visuals').fitTextToWidth(label, Math.max(24, slot.clientWidth - 10), {
                                floor: 0.55, property: '--slot-word-fit', target: label
                            });
                        });
                    }
                }
                const order = slot.querySelector('.slot-order');
                if (order) order.style.display = 'none';

                ctx.index += 1;
                state.set('phraseNextIdx', ctx.index);
                updateCounter(ctx);
                if (ctx.index >= ctx.expectedTexts.length) completeLine(ctx);
                return;
            }

            // 点错：抖一下并重播目标，但 index / 已填槽位 / 已用 token 全部保留
            const g = game();
            if (g && typeof g.noteWrongClick === 'function') g.noteWrongClick();
            showWrong(token);
        }

        /** token 尺寸/文字缩放：档位来自统一表，长词用 fit 回落并可换行 */
        function applyTokenMetrics(el, size, maxTextW, tier, short) {
            const text = el.dataset.text || '';
            const scale = tier || bubbleTextScale();
            const fontScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
            const fontPx = size * 0.36 * scale * fontScale;
            const avail = Math.max(44, maxTextW - 26);
            const estimatedFit = textFit(text, fontPx, avail, 0.6);
            let fit = estimatedFit;
            const label = el.querySelector('.token-text') || el;
            if (state.get('language') === 'en' && App.get('visuals')?.fitTextToWidth) {
                label.style.whiteSpace = 'nowrap';
                el.style.setProperty('--token-text-fit', '1');
                fit = App.get('visuals').fitTextToWidth(label, avail, {
                    floor: 0.42, property: '--token-text-fit', target: el
                });
            }
            const baseMin = short ? 46 : 52;

            el.style.setProperty('--token-size', Math.round(size) + 'px');
            el.style.setProperty('--token-text-fit', fit.toFixed(3));
            el.style.maxWidth = Math.round(maxTextW) + 'px';
            el.style.minWidth = Math.round(Math.min(maxTextW, Math.max(baseMin, size * 1.1))) + 'px';
            el.style.minHeight = Math.round(Math.max(short ? 46 : 52, size)) + 'px';
        }

        /** 槽位尺寸跟随对应 token 的真实大小，避免放入后整块面板重排 */
        function updateSlotSizes(ctx) {
            const short = isShortViewport();
            const narrow = window.innerWidth <= 600;
            const english = state.get('language') === 'en';
            const baseW = short ? 48 : (narrow ? 56 : 72);
            const baseH = short ? 46 : (narrow ? 66 : 80);
            const wrap = ctx.slots[0] && ctx.slots[0].parentElement;
            const avail = wrap ? wrap.clientWidth : 0;
            const gap = 6;
            const perSlot = ctx.slots.length && avail > 0
                ? (avail - gap * (ctx.slots.length - 1)) / ctx.slots.length
                : Infinity;
            const singleRow = english && perSlot >= 34;
            ctx.panel?.classList.toggle('slots-compact', english || perSlot <= 52);
            ctx.slots.forEach((slot, i) => {
                const text = ctx.expectedTexts[i];
                const twin = ctx.tokenEls.find(t => t.dataset.text === text);
                if (!twin) return;
                if (singleRow) {
                    const basis = Math.max(30, Math.floor(perSlot));
                    slot.style.minWidth = basis + 'px';
                    slot.style.maxWidth = (basis + 1) + 'px';
                    slot.style.flex = `1 1 ${basis}px`;
                    slot.style.minHeight = (short ? 46 : 48) + 'px';
                } else {
                    slot.style.minWidth = Math.max(baseW, Math.round(twin.offsetWidth) + 14) + 'px';
                    slot.style.minHeight = Math.max(baseH, Math.round(twin.offsetHeight) + 10) + 'px';
                    slot.style.maxWidth = '100%';
                    slot.style.flex = '';
                }
            });
        }

        /** 干扰 token 是可选项：极窄/极矮视口下降档仍放不下时移除，保证答案 token 可操作 */
        function removeDistractorTokens(ctx) {
            const kept = [];
            ctx.tokenEls.forEach(el => {
                if (el.dataset.answer === '0') el.remove();
                else kept.push(el);
            });
            ctx.tokenEls = kept;
        }

        /** 单次档位试排：返回是否满足容量约束，并留下最终位置 */
        function layoutOrderAttempt(ctx, tier, allowShrink) {
            const stageRect = utils.$('stage').getBoundingClientRect();
            const vw = stageRect.width;
            const vh = stageRect.height;
            const narrow = vw <= 600;
            const short = isShortViewport();
            const minTouch = minTouchTarget();

            _layer.style.setProperty('--bubble-text-scale', String(tier));
            ctx.panel.style.top = Math.round(measureTopEdge(stageRect)) + 'px';
            let panelRect = ctx.panel.getBoundingClientRect();

            const areaLeft = 10;
            const areaWidth = Math.max(120, vw - 20);
            const areaBottom = measureBottomEdge(stageRect, vh);
            let areaTop = Math.max(panelRect.bottom - stageRect.top + 14, 120);
            let areaHeight = Math.max(1, areaBottom - areaTop);

            const n = ctx.tokenEls.length;
            const maxTextW = short
                ? Math.max(100, areaWidth / 4 - 12)
                : (narrow ? Math.max(120, areaWidth / 2 - 18) : Math.min(320, areaWidth * 0.3));

            let cols = Math.max(1, Math.min(n, Math.floor(areaWidth / (short ? 120 : 190))));
            let rows = Math.ceil(n / cols);
            let cellW = areaWidth / cols;
            let cellH = Math.max(1, areaHeight / rows);
            let size = Math.max(minTouch, Math.min(100, Math.min(cellW * 0.8, cellH * 0.68)));

            const applyAll = () => ctx.tokenEls.forEach(el => {
                applyTokenMetrics(el, size, Math.min(maxTextW, cellW * 0.94), tier, short);
            });
            applyAll();

            // 行内最小间距：行与行之间至少留这么多，避免相邻行贴死
            const rowGap = 6;
            // 各行实测高度：token 内容高度并不一致（长词拼音换行会更高），
            // 一律按等分 cellH 居中会让高个子 token 越出本格、压到邻行。
            const measureRows = (forCols) => {
                const c = forCols || cols;
                const heights = [];
                ctx.tokenEls.forEach((el, i) => {
                    const r = Math.floor(i / c);
                    heights[r] = Math.max(heights[r] || 0, el.offsetHeight);
                });
                return heights;
            };
            // 散落区所需总高度：各行高度之和 + 行间距
            const rowsNeeded = (heights) => heights.reduce((sum, h) => sum + h, 0)
                + rowGap * Math.max(0, heights.length - 1);

            let fit = false;
            let rowHeights = [];
            // 两轮收敛：token 尺寸 ↔ 槽位面板高度 ↔ 散落区
            for (let pass = 0; pass < 2; pass++) {
                let maxW = 0;
                ctx.tokenEls.forEach(el => {
                    maxW = Math.max(maxW, el.offsetWidth);
                });
                cols = Math.max(1, Math.min(n, Math.floor(areaWidth / (maxW + 18))));
                rows = Math.ceil(n / cols);
                cellW = areaWidth / cols;
                cellH = Math.max(1, areaHeight / rows);

                updateSlotSizes(ctx);
                panelRect = ctx.panel.getBoundingClientRect();
                areaTop = Math.max(panelRect.bottom - stageRect.top + 14, 120);
                areaHeight = Math.max(1, areaBottom - areaTop);
                rows = Math.ceil(n / cols);
                cellH = Math.max(1, areaHeight / rows);

                rowHeights = measureRows();
                fit = maxW <= cellW * 0.96
                    && rowsNeeded(rowHeights) <= areaHeight
                    && panelRect.bottom - stageRect.top + minTouch <= areaBottom
                    && cellW >= minTouch
                    && cellH >= minTouch;
                if (fit) break;
                if (!allowShrink) break;

                const factor = Math.min(
                    cellW * 0.96 / Math.max(1, maxW),
                    areaHeight / Math.max(1, rowsNeeded(rowHeights)),
                    0.94
                );
                const next = Math.max(minTouch, Math.floor(size * factor));
                if (next >= size) break;
                size = next;
                applyAll();
            }

            applyAll();
            updateSlotSizes(ctx);
            panelRect = ctx.panel.getBoundingClientRect();
            areaTop = Math.max(panelRect.bottom - stageRect.top + 14, 120);
            areaHeight = Math.max(1, areaBottom - areaTop);
            rows = Math.ceil(n / cols);
            cellH = Math.max(1, areaHeight / rows);

            // 收敛兜底：个别 token（如拼音换行的「月亮」「星星」）会比同排其它 token 更高。
            // 行高按实测累加后若仍超出可用高度，继续等比缩小，避免上下溢出压到底部控件。
            if (allowShrink) {
                for (let guard = 0; guard < 8; guard++) {
                    let maxW = 0;
                    ctx.tokenEls.forEach(el => {
                        maxW = Math.max(maxW, el.offsetWidth);
                    });
                    rowHeights = measureRows();
                    if (maxW <= cellW * 0.96 && rowsNeeded(rowHeights) <= areaHeight) break;
                    const factor = Math.min(
                        cellW * 0.96 / Math.max(1, maxW),
                        areaHeight / Math.max(1, rowsNeeded(rowHeights)),
                        0.94
                    );
                    const next = Math.max(minTouch, Math.floor(size * factor));
                    if (next >= size) {
                        // 高度已到触控下限、但行带仍超出：token 高度被触控热区兜底，
                        // 继续缩尺寸无效。改为横向多分一列把行数降下来（列宽变窄后
                        // applyAll 会按新 cellW 重算 token 宽度与拼音行），从根本上
                        // 减少堆叠高度，避免末行越过 areaBottom 压住底部固定控件。
                        if (rowsNeeded(rowHeights) <= areaHeight) break;
                        let changed = false;
                        for (let tryCols = cols + 1; tryCols <= n; tryCols++) {
                            const tryCellW = areaWidth / tryCols;
                            if (tryCellW < minTouch + 8) break;
                            const trySize = Math.max(minTouch, Math.min(size, Math.floor(tryCellW * 0.8)));
                            ctx.tokenEls.forEach(el => applyTokenMetrics(el, trySize, Math.min(maxTextW, tryCellW * 0.94), tier, short));
                            let tMaxW = 0;
                            ctx.tokenEls.forEach(el => { tMaxW = Math.max(tMaxW, el.offsetWidth); });
                            const tHeights = measureRows(tryCols);
                            if (tMaxW <= tryCellW * 0.96 && rowsNeeded(tHeights) <= areaHeight) {
                                cols = tryCols;
                                cellW = tryCellW;
                                size = trySize;
                                changed = true;
                                break;
                            }
                        }
                        if (!changed) break;
                        applyAll();
                        continue;
                    }
                    size = next;
                    applyAll();
                }
            }

            // 最终几何复核：上面的 applyAll 与槽位面板重排会改变可用高度，
            // 早先算出的 fit 可能已失效。这里按最终尺寸重新判定。
            rowHeights = measureRows();
            let finalMaxW = 0;
            ctx.tokenEls.forEach(el => {
                finalMaxW = Math.max(finalMaxW, el.offsetWidth);
            });
            fit = finalMaxW <= cellW * 0.96
                && rowsNeeded(rowHeights) <= areaHeight
                && panelRect.bottom - stageRect.top + minTouch <= areaBottom
                && cellW >= minTouch
                && cellH >= minTouch;

            const renderedCount = ctx.tokenEls.length;
            const totalRows = Math.max(1, Math.ceil(renderedCount / cols));
            const lastRowIndex = totalRows - 1;
            const lastRowCount = Math.max(1, renderedCount - lastRowIndex * cols);
            // 行带按实测高度依次堆叠：每个 token 落在自己那一行的行带内，
            // 拼音换行导致的高 token 也不会越出本行、压到下一行。
            const rowTops = [];
            let cursor = areaTop;
            rowHeights.forEach((h, r) => {
                rowTops[r] = cursor;
                cursor += h + rowGap;
            });
            // 最后一道保险：整叠行带的下沿绝不能越过 areaBottom（底部固定控件的上沿）。
            // 瓷砖高度被触控热区兜底时，行带可能仍比可用空间高几像素；此时把整叠
            // 行带整体上移超出的量，宁可靠近题面面板，也不压住「动态/静态/级数」按钮。
            const stackBottom = cursor - rowGap;
            if (stackBottom > areaBottom) {
                const shift = stackBottom - areaBottom;
                for (let r = 0; r < rowTops.length; r++) rowTops[r] -= shift;
            }
            ctx.tokenEls.forEach((el, i) => {
                if (el._slotEl) return;
                const col = i % cols;
                const row = Math.floor(i / cols);
                // 末行不足时居中；完整行保持左右对称。
                const lastRowOffset = row === lastRowIndex && lastRowCount < cols
                    ? (cols - lastRowCount) / 2
                    : 0;
                const cx = areaLeft + cellW * (col + 0.5 + lastRowOffset);
                const cy = rowTops[row] + (rowHeights[row] || 0) / 2;
                el._home = { left: cx, top: cy };
                el.style.left = cx + 'px';
                el.style.top = cy + 'px';
            });

            const minSlot = Math.min.apply(null, ctx.slots.map(s => Math.min(s.offsetWidth, s.offsetHeight)));
            const minTok = Math.min.apply(null, ctx.tokenEls.map(e => Math.min(e.offsetWidth, e.offsetHeight)));
            fit = fit && minSlot >= minTouch && minTok >= minTouch;

            return {
                fit,
                cols,
                rows,
                cellW,
                cellH,
                areaLeft,
                areaTop,
                areaWidth,
                areaHeight,
                maxTextW,
                tier,
                minSlot,
                minTok
            };
        }

        /** 竖屏学词语静态题优先保留完整六 token，不因轻微越界丢弃可选项。 */
        function preferSixWordTokens() {
            const currentTopic = state.get('currentTopic') || {};
            return currentTopic.id === 'zh-words'
                && state.get('currentMode') === 'static-order'
                && state.get('orderedStyle') !== 'dynamic'
                && typeof window !== 'undefined'
                && window.innerHeight > window.innerWidth;
        }

        /** 排列面板与散落 token：优先 x2，放不下按统一档位降档，最后才移除干扰项 */
        function layoutOrderTokens(ctx) {
            if (!ctx || !ctx.panel) return;
            const tiers = textTiers();
            const lowest = tiers[tiers.length - 1];
            let chosen = null;
            let result = null;

            for (let i = 0; i < tiers.length; i++) {
                const trial = layoutOrderAttempt(ctx, tiers[i], false);
                if (trial.fit) {
                    chosen = tiers[i];
                    result = trial;
                    break;
                }
            }

            if (chosen === null) {
                // 干扰项本身是可选的：先移除干扰 token，再在最低档做尺寸回落
                if (!preferSixWordTokens()) removeDistractorTokens(ctx);
                chosen = lowest;
                // 兜底一律允许继续缩小：缩小尺寸不会丢 token，
                // 竖屏学词语保留六个完整 token 的前提是它们不重叠。
                result = layoutOrderAttempt(ctx, lowest, true);
            }

            ctx.tier = chosen;
            ctx.layout = result;
        }

        /**
         * 创建有序内容 token。
         * @param {{text:string,pinyin?:string,answer?:boolean}} def
         * @param {object} ctx
         * @param {{draggable?:boolean}} [options] draggable=false 用于「依次点击」模式（不绑拖拽）
         */
        function createOrderToken(def, ctx, options) {
            const draggable = !options || options.draggable !== false;
            const el = document.createElement('div');
            el.className = 'static-token';
            // 幽暗森林：散落 token 也随机乱形 / 黑白灰；进入槽位时 CSS 收起这些装饰。
            if ((currentSkin() || {}).scatter === true) {
                const spawn = App.get('spawn');
                const shapeCount = Number(spawn && spawn.SCATTER_SHAPE_COUNT) || 14;
                el.classList.add('chaos-shape-' + Math.floor(Math.random() * shapeCount));
                const tones = (spawn && spawn.SCATTER_TONE_CLASSES) || ['', 'chaos-inverted'];
                const tone = tones[Math.floor(Math.random() * tones.length)];
                if (tone) el.classList.add(tone);
            }
            el.dataset.text = def.text;
            el.dataset.pinyin = def.pinyin || '';
            el.dataset.answer = def.answer ? '1' : '0';
            el.setAttribute('role', 'button');
            el.setAttribute('tabindex', '0');
            el.setAttribute('aria-label', def.text);

            const textEl = document.createElement('span');
            textEl.className = 'token-text';
            textEl.textContent = def.text;
            el.appendChild(textEl);

            if (def.pinyin && state.get('showPinyin') !== false) {
                const py = document.createElement('span');
                py.className = 'token-pinyin';
                py.textContent = def.pinyin;
                el.appendChild(py);
            }

            if (draggable) {
                el.addEventListener('pointerdown', (e) => startTokenDrag(e, el, ctx));
            } else {
                // 点按拼句：只绑定 click，触屏点按即触发，不参与拖拽
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    onTapToken(el, ctx);
                });
            }
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (ctx.completed) return;
                    if (draggable) selectToken(el, ctx);
                    else onTapToken(el, ctx);
                }
            });
            return el;
        }

        // ---------------- 点按式替代操作 ----------------

        function selectToken(token, ctx) {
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

        function onSlotClick(slot) {
            const ctx = _orderCtx;
            if (!ctx || ctx.completed || ctx.lineDone || isBusy()) return;
            if (ctx.selected) {
                placeToken(ctx.selected, slot, ctx);
                return;
            }
            // 没有选中 token 时，点已填槽位 = 把 token 取回散落区
            const token = ctx.slotToken.get(slot);
            if (token) removeTokenFromSlot(token, ctx);
        }

        function onLayerClick(e) {
            const ctx = _orderCtx;
            if (!ctx || ctx.completed || ctx.lineDone) return;
            if (e.target.closest && (e.target.closest('.static-token') || e.target.closest('.static-slot'))) return;
            if (ctx.selected) {
                ctx.selected.classList.remove('selected');
                ctx.selected = null;
            }
        }

        // ---------------- 拖拽（Pointer Events，兼容鼠标 / 触屏 / 触控笔） ----------------

        /** 吸附：返回指针最近的槽位（按矩形边界距离），半径至少 56px 或 1.2 倍槽宽 */
        function findSnapSlot(x, y, ctx) {
            let best = null;
            let bestDist = Infinity;
            let bestW = 0;
            ctx.slots.forEach(slot => {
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

        function setSnapHighlight(ctx, slot) {
            ctx.slots.forEach(s => s.classList.toggle('snap-target', s === slot));
        }

        function clearSnapHighlight(ctx) {
            if (!ctx) return;
            ctx.slots.forEach(s => s.classList.remove('snap-target'));
        }

        function startTokenDrag(e, token, ctx) {
            if (_orderCtx !== ctx || ctx.completed || ctx.lineDone || isBusy()) return;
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

        function onTokenMove(e) {
            const d = _drag;
            if (!d || e.pointerId !== d.pointerId) return;
            const dx = e.clientX - d.startX;
            const dy = e.clientY - d.startY;
            if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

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

        function onTokenUp(e) {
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

        function returnTokenHome(token, ctx) {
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

        // ---------------- 槽位 / 判定 ----------------

        function placeToken(token, slot, ctx) {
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
                if (label && App.get('visuals')?.fitTextToWidth) {
                    label.style.setProperty('--slot-word-fit', '1');
                    if (label.classList) label.classList.remove('slot-word-wrap');
                    requestAnimationFrame(() => {
                        if (!token.isConnected || token._slotEl !== slot) return;
                        // token 自己的 max-width / 槽位宽度取较小者，避免按“槽位宽”误判为已放下。
                        const avail = Math.max(24, label.clientWidth || slot.clientWidth - 10);
                        App.get('visuals').fitTextToWidth(label, avail, {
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
            checkOrder(ctx);
        }

        function removeTokenFromSlot(token, ctx) {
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

        function updateCounter(ctx) {
            if (!ctx || !ctx.counter) return;
            let filled = 0;
            if (ctx.tap) filled = ctx.index;
            else ctx.slots.forEach(s => { if (ctx.slotToken.has(s)) filled++; });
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

        function clearWrong(ctx) {
            if (!ctx) return;
            ctx.wrongChecked = false;
            ctx.slots.forEach(s => s.classList.remove('wrong'));
        }

        function checkOrder(ctx) {
            if (!ctx || ctx.completed || ctx.lineDone) return;
            const allFilled = ctx.slots.every(s => ctx.slotToken.has(s));
            if (!allFilled) return;

            const got = ctx.slots.map(s => ctx.slotToken.get(s).dataset.text);
            const ok = got.length === ctx.expectedTexts.length
                && got.every((t, i) => utils.sameText(t, ctx.expectedTexts[i]));
            if (ok) {
                completeLine(ctx);
                return;
            }
            if (!ctx.wrongChecked) {
                ctx.wrongChecked = true;
                ctx.slots.forEach(s => s.classList.add('wrong'));
                const g = game();
                if (g && typeof g.noteWrongClick === 'function') g.noteWrongClick();
                const utilsGame = App.get('utilsGame');
                const effects = App.get('effects');
                const audio = App.get('audio');
                utilsGame.awardWrong();
                effects.showFail(ctx.slots[0] || _layer);
                audio.playSound('fail');
            }
        }

        /**
         * 完成当前一句：
         * - 古诗：锁定本句（不可再改）→ 推进到下一句并重建面板；整首最后一句命中才结算；
         * - 非诗：与原来一样，一次完成整条。
         * 已锁定的句子保存在 staticModes 的 lineIdx 中，点错/等待/暂停都不会回退。
         */
        function completeLine(ctx) {
            if (!ctx || ctx.lineDone || ctx.completed) return;
            ctx.lineDone = true;
            ctx.slots.forEach(s => {
                s.classList.remove('wrong');
                s.classList.add('correct');
                const order = s.querySelector('.slot-order');
                if (order) order.style.display = 'none';
            });
            updateCounter(ctx);

            const staticModes = App.get('staticModes');
            const audio = App.get('audio');
            const isPoem = !!(ctx.data && ctx.data.isPoem);
            if (isPoem) audio.playSound('phrase');   // 只给一句完成的小提示，不朗读（整首结束时才读）

            const whole = (staticModes && typeof staticModes.advanceLine === 'function')
                ? staticModes.advanceLine()
                : true;
            if (whole) {
                finishSequence(ctx);
                return;
            }

            // 进入下一句：进度归零只发生在这里（句已完成），不是回退
            state.set('phraseNextIdx', 0);
            const g = game();
            // 「题面常显」下同步刷新为当前句，避免顶部一直停留在第一句
            if (g && typeof g.updateTargetDisplay === 'function') g.updateTargetDisplay();
            // 学古诗：下一句，再念下一句（只念当前一句，不全念完）
            if (isPoem && staticModes && typeof staticModes.getOrderData === 'function') {
                const order = staticModes.getOrderData();
                const nextLine = order && Array.isArray(order.lines) ? order.lines[order.lineIdx] : null;
                const nextText = nextLine ? String(nextLine.text || '').trim() : '';
                const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
                if (nextText) {
                    if (g && typeof g.runWhenActive === 'function') g.runWhenActive(() => audio.speakIdiom(nextText, lang), 200);
                    else setTimeout(() => audio.speakIdiom(nextText, lang), 200);
                }
            }
            const next = () => exports.renderBatch();
            if (g && typeof g.runWhenActive === 'function') g.runWhenActive(next, 700);
            else setTimeout(next, 700);
        }

        /** 整首（或整条）完成：拖拽与点击拼句共用同一套计分 / 庆祝 / 朗读 / 换题 */
        /**
         * 英语日常口语（en-sentences）完全答对后：**提示中文意思**。
         * 取 currentTarget.zh / ctx 携带的中文，附在题面下方 `.sentence-zh`；不朗读、不改变判定。
         */
        function showChineseMeaning(ctx) {
            const topic = state.get('currentTopic') || {};
            const topicId = topic.id || '';
            const key = topic.key || '';
            const isEnglishSentenceTopic = state.get('language') === 'en'
                && (topicId === 'en-sentences' || key === 'sentences' || topic.type === 'sentence' || topic.playType === 'sentence');
            if (!isEnglishSentenceTopic) return;
            // 中文意思来源：currentTarget.zh / ctx 数据 / 当前句对应词条
            let zh = '';
            const target = state.get('currentTarget') || {};
            zh = String(target.zh || target.meaning || '').trim();
            if (!zh && ctx && ctx.data) zh = String(ctx.data.zh || ctx.data.meaning || '').trim();
            if (!zh && ctx && ctx.data && Array.isArray(ctx.data.targetItem)) zh = '';
            if (!zh) {
                // 从主题词条里按英文原文匹配中文
                const text = String((ctx && ctx.data && ctx.data.targetText) || target.text || '').trim();
                const items = topic.items || [];
                const found = items.find(it => it && String(it.text || '').trim() === text);
                if (found) zh = String(found.zh || found.meaning || '').trim();
            }
            if (!zh) return;
            const targetEl = utils.$('target-text');
            if (!targetEl) return;
            // 英文原文 + 中文意思：拼句槽位已经展示完整英文，题面不再重复同一句；
            // 只保留中文释义，避免“上方题面 + 下方槽位”两处显示同一串单词。
            const english = String((ctx && ctx.data && ctx.data.targetText) || (state.get('currentTarget') || {}).text || '').trim();
            const showEnglish = state.get('currentMode') !== 'static-order';
            targetEl.textContent = '';
            targetEl.dataset.plainText = english;
            if (showEnglish && english) targetEl.appendChild(document.createTextNode(english));
            // 去重：避免重复追加
            targetEl.querySelectorAll('.sentence-zh').forEach(el => el.remove());
            const span = document.createElement('span');
            span.className = 'sentence-zh';
            span.textContent = zh;
            if (showEnglish) {
                const br = document.createElement('span');
                br.className = 'sentence-zh-break';
                targetEl.appendChild(br);
            }
            targetEl.appendChild(span);
            // 确保题面可见
            const gs = utils.$('game-screen');
            if (gs) gs.classList.add('order-hint-visible');
            const td = utils.$('target-display');
            if (td) td.classList.remove('hint-hidden');
        }

        function finishSequence(ctx) {
            if (!ctx || ctx.completed) return;
            ctx.completed = true;
            ctx.slots.forEach(s => {
                s.classList.remove('wrong');
                s.classList.add('correct');
            });

            const utilsGame = App.get('utilsGame');
            const effects = App.get('effects');
            const audio = App.get('audio');
            const ui = App.get('ui');
            const g = game();
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';

            utilsGame.awardCorrect(state.get('streak'));
            if (ui && typeof ui.updateGameDisplay === 'function') ui.updateGameDisplay();
            effects.celebratePhraseCompletion();
            const isPoem = !!(ctx.data && ctx.data.isPoem);
            const text = String((ctx.data && ctx.data.targetText) || '');
            state.set('phraseNextIdx', ctx.expectedTexts.length);
            if (g && typeof g.lockCurrentTarget === 'function') g.lockCurrentTarget();

            // 换下一题统一等到朗读结束（或兜底计时到），不再用固定延时把整首/整句掐断
            const schedule = (fn, ms) => (g && typeof g.runWhenActive === 'function')
                ? g.runWhenActive(fn, ms) : setTimeout(fn, ms);
            let advanced = false;
            const goNext = () => {
                if (advanced) return;
                advanced = true;
                if (g && typeof g.pickNewTarget === 'function') g.pickNewTarget();
            };

            if (isPoem) {
                // 整首诗点完后：先把整首诗显示出来，再将整首诗念一遍（温习）
                const g2 = game();
                if (g2 && typeof g2.updateTargetDisplay === 'function') g2.updateTargetDisplay();
                audio.speakIdiom(text, lang, { gender: 'male', onDone: () => schedule(goNext, 900) }); // 最终整首再报：男声
                const chars = text.replace(/[。，！？、；：\s]/g, '').length;
                schedule(goNext, Math.min(30000, 2500 + chars * 360));
            } else {
                // 普通成语 / 词句组合 / 句子：整条播放一遍；不再第二遍重读。
                audio.speakIdiom(text, lang, { gender: 'male', onDone: () => schedule(goNext, 700) }); // 答对后最终再报：男声
                // 英语日常口语：完全答对后，**也提示中文意思**，让小朋友知道这句英语是什么意思
                if (state.get('language') === 'en') showChineseMeaning(ctx);
                const units = state.get('language') === 'en'
                    ? text.split(/\s+/).filter(Boolean).length
                    : text.replace(/\s/g, '').length;
                schedule(goNext, Math.min(20000, 1200 + units * (state.get('language') === 'en' ? 450 : 330)));
            }
        }


    });
})();
