// @ts-check
// ====== hud.js — 游戏内 HUD 与玩法切换（视图层模块）======
// 从 game.js 拆出：这里只负责“切换条长什么样、当前选中哪项、点选后写哪个偏好”，
// 关卡重开由 game 通过 configure({ restart }) 注入，避免视图层反向依赖游戏状态机。
(function () {
    'use strict';

    App.register('hud', /** @param {any} exports */ function (exports) {
        const state = App.get('state');
        const ui = App.get('ui');
        const modes = App.get('modes');
        const utils = App.get('utils');

        /** @type {((topic: any) => void) | null} */
        let _restart = null;
        /** 由 game 组合根注入：切换呈现方式后按当前档位重开本关。 */
        /** @param {{ restart?: (topic: any) => void }} options */
        exports.configure = function (options) {
            if (options && typeof options.restart === 'function') _restart = options.restart;
        };

        const ORDER_STYLES = [
            { id: 'tap', name: '点击', label: '👆 点击' },
            { id: 'drag', name: '拖拽', label: '🧩 拖拽' },
            { id: 'dynamic', name: '动态', label: '🎬 动态' }
        ];
        const FIND_STYLES = [
            { id: 'dynamic', name: '动态', label: '🎬 动态' },
            { id: 'static', name: '静态', label: '🧊 静态' }
        ];
        /** @type {any} */
        let _orderSwitchEl = null;

        /** @param {any} topic */
        function isOrderTopic(topic) {
            const staticModes = App.get('staticModes');
            return !!(staticModes && typeof staticModes.isOrderedTopic === 'function'
                && staticModes.isOrderedTopic(topic));
        }

        /** @param {any} topic */
        function isPairWordTopic(topic) {
            return !!topic && (topic.playType === 'word-pair' || topic.type === 'word-pair');
        }

        /** @param {any} topic */
        function playStyleSwitchInfo(topic) {
            const isOrder = isOrderTopic(topic);
            const isPairWord = isPairWordTopic(topic);
            let modeId = state.get('currentMode');
            try {
                if (topic && modes && typeof modes.resolveModeId === 'function') modeId = modes.resolveModeId(topic);
            } catch (err) { console.warn('resolve mode for style switch failed', err); }
            const findLike = new Set(['find', 'static-find', 'peek', 'odd', 'rush']);
            const isFind = findLike.has(modeId);
            return {
                isOrder,
                isFind,
                isPairWord,
                visible: !!topic && !state.get('fighterMode') && (isOrder || isFind || isPairWord)
            };
        }

        function currentOrderStyle() {
            const s = state.get('orderedStyle');
            return s === 'drag' || s === 'dynamic' ? s : 'tap';
        }

        function ensureOrderSwitch() {
            if (_orderSwitchEl && _orderSwitchEl.isConnected) return _orderSwitchEl;
            const wrap = document.createElement('div');
            wrap.id = 'order-style-switch';
            wrap.setAttribute('role', 'group');
            wrap.setAttribute('aria-label', '玩法切换');
            wrap.style.cssText = [
                'display:none', 'align-items:center', 'padding:4px',
                'border-radius:999px', 'background:rgba(255,255,255,.94)',
                'border:2px solid rgba(255,255,255,.9)',
                'box-shadow:0 6px 16px rgba(140,110,85,.18)'
            ].join(';');
            ui.ensureSwitchBar().appendChild(wrap);
            _orderSwitchEl = wrap;
            return wrap;
        }

        function syncOrderSwitch() {
            const wrap = ensureOrderSwitch();
            const topic = state.get('currentTopic');
            const { isOrder, visible } = playStyleSwitchInfo(topic);
            if (!visible) {
                wrap.style.display = 'none';
                ui.closeStylePicker();
                return;
            }
            const options = isOrder ? ORDER_STYLES : FIND_STYLES;
            const current = isOrder ? currentOrderStyle() : (state.get('playStyle') === 'static' ? 'static' : 'dynamic');
            wrap.setAttribute('aria-label', isOrder ? '拼句呈现方式' : '泡泡呈现方式');
            wrap.dataset.switchKind = isOrder ? 'order' : 'find';
            wrap.innerHTML = '';

            // 和「级数」一样：外露一颗按钮，点开才显示选项；选项按钮始终在 DOM 中
            // （隐藏在弹层里），外部读取 data-* / aria-pressed 仍能拿到当前玩法。
            const apply = (/** @type {{ id: string, name: string, label: string }} */ opt) => {
                if (current === opt.id) { ui.closeStylePicker(); return; }
                try {
                    state.savePref(isOrder ? 'orderedStyle' : 'playStyle', opt.id);
                } catch (err) { console.error(err); return; }
                // 换呈现方式按新内核重开本局，避免两套渲染同时存在；档位还原规则共用。
                if (typeof _restart === 'function') _restart(topic);
                ui.showLevelToast(`已切换为${opt.name}，重新开始本关`);
                ui.closeStylePicker();
            };

            const active = options.find(o => o.id === current) || options[0];
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.textContent = active.label + ' ▾';
            trigger.dataset.styleTrigger = '1';
            trigger.style.cssText = [
                'border:0', 'border-radius:999px', 'padding:7px 10px', 'font-size:0.9rem',
                'font-weight:700', 'line-height:1.1', 'cursor:pointer', 'white-space:nowrap',
                'background:linear-gradient(135deg,#FF9AA6,#FFB07E)', 'color:var(--ink-on-light)'
            ].join(';');
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                ui.closeLevelPicker();
                const pop = document.getElementById('style-picker-overlay');
                if (pop) { pop.style.display = pop.style.display === 'none' ? 'block' : 'none'; }
            });
            wrap.appendChild(trigger);

            const pop = document.createElement('div');
            pop.id = 'style-picker-overlay';
            pop.style.display = 'none';
            const title = document.createElement('div');
            title.textContent = '选择玩法';
            title.style.cssText = 'font-weight:800;color:#8C7A6D;text-align:center;margin-bottom:6px;font-size:.9rem;';
            pop.appendChild(title);
            options.forEach(opt => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'style-option';
                btn.textContent = opt.label;
                btn.dataset.orderStyle = opt.id;
                btn.dataset.playStyle = opt.id;
                btn.setAttribute('aria-pressed', current === opt.id ? 'true' : 'false');
                btn.addEventListener('click', (e) => { e.stopPropagation(); apply(opt); });
                pop.appendChild(btn);
            });
            wrap.appendChild(pop);
            setTimeout(() => {
                const onDoc = (/** @type {MouseEvent} */ ev) => { if (!wrap.contains(/** @type {Node} */ (ev.target))) ui.closeStylePicker(); };
                document.addEventListener('click', onDoc, { once: true });
            }, 0);
            wrap.style.display = 'flex';
        }

        /** 底部「动态 / 静态」当前应选中的一侧（有序主题看 orderedStyle，其余看 playStyle） */
        /** @param {any} topic */
        function currentModeChoice(topic) {
            if (isOrderTopic(topic)) return currentOrderStyle() === 'dynamic' ? 'dynamic' : 'static';
            return state.get('playStyle') === 'static' ? 'static' : 'dynamic';
        }

        /** 近义词 / 反义词组合主题：同一关卡内切换题库。 */
        /** @param {any} topic */
        function isPairRelationTopic(topic) {
            return !!topic && topic.id === 'zh-antonyms';
        }

        /** 同步底部切换的显示与选中态；根据主题显示动态/静态或近义词/反义词。 */
        function syncModeBar() {
            const topic = state.get('currentTopic');
            const bar = utils.$('mode-speed-bar');
            const { visible: modeVisible } = playStyleSwitchInfo(topic);
            const pairRelationVisible = isPairRelationTopic(topic);
            if (bar) bar.style.display = (modeVisible || pairRelationVisible) ? 'flex' : 'none';

            const current = currentModeChoice(topic);
            utils.qsa('#mode-speed-bar .btn[data-mode]').forEach(/** @param {any} btn */ btn => {
                btn.style.display = modeVisible ? '' : 'none';
                btn.classList.toggle('selected', modeVisible && btn.getAttribute('data-mode') === current);
            });

            const pairRelationSwitch = utils.$('pair-relation-switch');
            const pairRelation = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            if (pairRelationSwitch) pairRelationSwitch.style.display = pairRelationVisible ? 'inline-flex' : 'none';
            utils.qsa('#pair-relation-switch .btn').forEach(/** @param {any} btn */ btn => {
                const selected = pairRelationVisible && btn.getAttribute('data-pair-relation') === pairRelation;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
            });
        }

        exports.sync = function () {
            syncOrderSwitch();
            syncModeBar();
        };

        exports.hideOrderSwitch = function () {
            if (_orderSwitchEl) _orderSwitchEl.style.display = 'none';
        };

        /**
         * 底部动态/静态切换的唯一入口。
         * 有序拼句主题写 orderedStyle，其余主题写 playStyle；切换后按新内核重开本关。
         */
        exports.setCurrentMode = function (/** @type {string} */ mode) {
            const next = mode === 'static' ? 'static' : 'dynamic';
            const topic = state.get('currentTopic');
            if (isOrderTopic(topic)) {
                if (next === 'dynamic') {
                    state.savePref('orderedStyle', 'dynamic');
                } else {
                    // 保留之前选过的静态形态（点击/拖拽），没有就默认点击
                    const prev = state.get('orderedStyle');
                    const staticStyle = prev === 'drag' ? 'drag' : 'tap';
                    state.savePref('orderedStyle', staticStyle);
                    state.set('staticOrderStyle', staticStyle);
                }
            }
            state.savePref('playStyle', next);
            syncModeBar();
            if (!topic || !state.get('gameActive')) return;
            if (typeof _restart === 'function') _restart(topic);
        };

        /** 近义词 / 反义词切换：保留级数，按当前选择重开本关。 */
        exports.setPairRelation = function (/** @type {string} */ relation) {
            const next = relation === 'synonym' ? 'synonym' : 'antonym';
            const topic = state.get('currentTopic');
            if (!isPairRelationTopic(topic)) return;
            const current = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            if (current === next) {
                syncModeBar();
                return;
            }
            state.savePref('pairRelation', next);
            syncModeBar();
            if (state.get('gameActive') && typeof _restart === 'function') _restart(topic);
        };
    });
})();
