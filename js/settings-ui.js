// ====== settings-ui.js — 设置面板唯一渲染/绑定实现 ======
// 主菜单的 #settings-panel 与游戏内 #pause-screen 都挂载这一份组件：
// 字段来自 settings-schema.js，值来自 state。
// 新增设置项时只改 schema，两处面板自动同步，不再维护两份 HTML / 两套事件。

(function () {
    'use strict';

    App.register('settingsUI', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const schema = App.get('settingsSchema');

        /** prefix -> { host } */
        const _instances = new Map();

        function make(tag, className, text) {
            const el = document.createElement(tag);
            if (className) el.className = className;
            if (text != null) el.textContent = text;
            return el;
        }

        function labelHtml(field) {
            return `<span class="label-main">${field.label}:</span>`
                + `<span class="label-pinyin">${field.pinyin || ''}</span>`;
        }

        function buildSlider(field, prefix) {
            const id = prefix + field.id;
            const valueId = prefix + field.valueId;
            const range = schema.RANGES[field.key];
            const row = make('div', 'setting-row');

            const label = make('label');
            label.htmlFor = id;
            label.innerHTML = labelHtml(field) + `<span id="${valueId}"></span>`;
            row.appendChild(label);

            const input = document.createElement('input');
            input.type = 'range';
            input.id = id;
            input.min = String(range.min);
            input.max = String(range.max);
            input.value = String(state.get(field.key));
            row.appendChild(input);

            const valueEl = label.querySelector('#' + valueId);
            const render = value => {
                if (valueEl) valueEl.textContent = schema.getLabel(field.key, value);
            };
            render(input.value);

            input.addEventListener('input', () => {
                const v = parseInt(input.value, 10);
                if (!isFinite(v)) return;
                try {
                    state.savePref(field.key, v);
                } catch (err) {
                    console.error(err);
                    return;
                }
                if (field.applyScales) state.applyScales();
                render(v);
            });
            return row;
        }

        function buildToggle(field, prefix) {
            const id = prefix + field.id;
            const row = make('div', 'setting-row setting-row-toggle' + (field.className ? ' ' + field.className : ''));
            if (field.title) row.title = field.title;

            const label = make('label');
            label.htmlFor = id;
            label.innerHTML = labelHtml(field);
            row.appendChild(label);

            const switchLabel = make('label', 'mini-switch');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.id = id;
            switchLabel.appendChild(input);
            switchLabel.appendChild(make('span', 'mini-slider'));
            row.appendChild(switchLabel);

            input.addEventListener('change', () => {
                try {
                    state.savePref(field.key, input.checked);
                } catch (err) {
                    console.error(err);
                    return;
                }
                applyAfterChange(field, input.checked);
            });
            return row;
        }

        function buildSelect(field, prefix) {
            const id = prefix + field.id;
            const row = make('div', 'setting-row');
            if (field.title) row.title = field.title;

            const label = make('label');
            label.htmlFor = id;
            label.innerHTML = labelHtml(field);
            row.appendChild(label);

            const select = make('select', 'setting-select');
            select.id = id;
            const fieldOptions = typeof field.options === 'function' ? field.options() : (field.options || []);
            fieldOptions.forEach(opt => {
                const option = document.createElement('option');
                option.value = opt.value;
                option.textContent = opt.label;
                select.appendChild(option);
            });
            select.addEventListener('change', () => {
                try {
                    state.savePref(field.key, select.value);
                } catch (err) { console.error(err); return; }
                applyAfterChange(field, select.value);
                // 依赖型设置项（如「淡化等待」只在自动淡化时有用）立即收起，减少视觉噪音
                refreshConditionals();
            });
            row.appendChild(select);
            return row;
        }

        function buildField(field, prefix) {
            let row = null;
            if (field.control === 'slider') row = buildSlider(field, prefix);
            else if (field.control === 'toggle') row = buildToggle(field, prefix);
            else if (field.control === 'select') row = buildSelect(field, prefix);
            if (!row) return null;
            if (field.full) row.dataset.full = '1';
            row.dataset.settingControl = field.control;
            if (field.key) row.dataset.settingKey = field.key;
            return row;
        }

        function buildGroup(group, prefix, options) {
            // 可折叠分组：家长可收起暂时不调的一组，设置页不再迫使孩子读完整张长表
            const section = make('details', 'settings-section');
            section.open = group.collapsed !== true;
            if (group.id === 'learning') section.classList.add('settings-learning-section');
            const summary = make('summary', 'settings-summary');
            summary.appendChild(make('span', 'settings-summary-title', group.title));
            summary.appendChild(make('span', 'settings-chevron', '▾'));
            section.appendChild(summary);

            const grid = make('div', 'settings-grid' + (group.gridClass ? ' ' + group.gridClass : ''));
            (group.fields || []).forEach(field => {
                const row = buildField(field, prefix);
                if (row) grid.appendChild(row);
            });
            section.appendChild(grid);

            if (group.note && options.showNotes !== false) {
                section.appendChild(make('p', 'asset-credit settings-note', group.note));
            }
            return section;
        }

        /** 只在需要时出现的相关设置项：默认「不自动淡化」时隐藏等待时长 */
        function refreshConditionals() {
            const hideDelay = state.get('hintEffect') === 'off';
            _instances.forEach((_, prefix) => {
                const row = document.getElementById(prefix + 'hint-effect-delay')?.closest('.setting-row');
                if (row) row.classList.toggle('is-conditional-hidden', hideDelay);
            });
        }

        function applyAfterChange(field, value) {
            const game = App.get('game');
            // 换皮肤在任何页面都立即生效（欢迎页 / 菜单 / 结算页打开设置也一样）
            if (field.after === 'apply-skin') {
                if (game && typeof game.applySkinById === 'function') {
                    game.applySkinById(String(value) === 'random' ? '' : String(value));
                }
                return;
            }
            if (!state.get('gameActive')) return;
            if (field.after === 'refresh-labels') {
                if (game && typeof game.refreshAuxLabels === 'function') game.refreshAuxLabels();
                if (field.key === 'showPinyin' && game && typeof game.updateTargetDisplay === 'function') {
                    game.updateTargetDisplay();
                }
            } else if (field.after === 'refresh-target') {
                if (game && typeof game.updateTargetDisplay === 'function') game.updateTargetDisplay();
                if (value) game?.showHint?.();
                else game?.hideHint?.();
            } else if (field.after === 'refresh-hint') {
                game?.showHint?.();
            }
        }

        /** 挂载一份设置组件到指定容器 */
        function mount(containerId, prefix, options) {
            const host = document.getElementById(containerId);
            if (!host) return null;
            host.innerHTML = '';
            schema.GROUPS.forEach(group => host.appendChild(buildGroup(group, prefix, options || {})));
            _instances.set(prefix, { host });
            sync(prefix);
            return host;
        }

        /** 把 state 的当前值同步到面板（打开面板 / 音色列表变化 / 另一面板改值后调用） */
        function sync(prefix) {
            const inst = _instances.get(prefix);
            if (!inst) return;
            schema.GROUPS.forEach(group => (group.fields || []).forEach(field => {
                const input = document.getElementById(prefix + field.id);
                if (!input) return;
                if (field.control === 'slider') {
                    input.value = String(state.get(field.key));
                    const valueEl = document.getElementById(prefix + field.valueId);
                    if (valueEl) valueEl.textContent = schema.getLabel(field.key, state.get(field.key));
                } else if (field.control === 'toggle') {
                    input.checked = !!state.get(field.key);
                } else if (field.control === 'select') {
                    const opts = typeof field.options === 'function' ? field.options() : (field.options || []);
                    input.value = state.get(field.key) || (opts[0] ? opts[0].value : '');
                }
            }));
            refreshConditionals();
        }

        function syncAll() {
            _instances.forEach((_, prefix) => sync(prefix));
        }

        /** 初始化：把同一份组件挂到主设置面板与暂停面板 */
        exports.init = function () {
            mount('settings-mount', '', { showNotes: true });
            mount('pause-settings-mount', 'pause-', { showNotes: false });
            refreshConditionals();
        };

        exports.mount = mount;
        exports.sync = sync;
        exports.syncAll = syncAll;
    });
})();
