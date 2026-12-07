// ====== settings-ui.js — 设置面板唯一渲染/绑定实现 ======
// 主菜单的 #settings-panel 与游戏内 #pause-screen 都挂载这一份组件：
// 字段来自 settings-schema.js，值来自 state，音色来自 audio。
// 新增设置项时只改 schema，两处面板自动同步，不再维护两份 HTML / 两套事件。

(function () {
    'use strict';

    App.register('settingsUI', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const schema = App.get('settingsSchema');
        const audio = App.get('audio');

        /** 两个面板共享的「显示全部音色」展开状态（不是持久化设置） */
        let _showAllVoices = false;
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
                if (field.uiFlag === 'voiceShowAll') {
                    _showAllVoices = input.checked;
                    syncAll();
                    return;
                }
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

            const select = make('select', 'voice-select');
            select.id = id;
            (field.options || []).forEach(opt => {
                const option = document.createElement('option');
                option.value = opt.value;
                option.textContent = opt.label;
                select.appendChild(option);
            });
            select.addEventListener('change', () => {
                try {
                    state.savePref(field.key, select.value);
                } catch (err) { console.error(err); }
            });
            row.appendChild(select);
            return row;
        }

        function buildVoice(field, prefix) {
            const id = prefix + field.id;
            const testId = prefix + field.testId;
            const row = make('div', 'setting-row setting-voice-row');

            const label = make('label');
            label.htmlFor = id;
            label.innerHTML = labelHtml(field);
            row.appendChild(label);

            const select = make('select', 'voice-select');
            select.id = id;
            row.appendChild(select);

            const testBtn = make('button', 'voice-test-btn');
            testBtn.type = 'button';
            testBtn.id = testId;
            testBtn.innerHTML = '<span class="btn-main">🔈 试听</span><span class="btn-pinyin">Shìtīng</span>';
            testBtn.addEventListener('click', () => {
                if (audio && typeof audio.previewVoice === 'function') {
                    audio.previewVoice(field.previewLang, state.get(field.key));
                }
            });
            row.appendChild(testBtn);
            return row;
        }

        function buildField(field, prefix) {
            let row = null;
            if (field.control === 'slider') row = buildSlider(field, prefix);
            else if (field.control === 'toggle') row = buildToggle(field, prefix);
            else if (field.control === 'select') row = buildSelect(field, prefix);
            else if (field.control === 'voice') row = buildVoice(field, prefix);
            if (!row) return null;
            if (field.full) row.dataset.full = '1';
            row.dataset.settingControl = field.control;
            if (field.key) row.dataset.settingKey = field.key;
            return row;
        }

        function buildGroup(group, prefix, options) {
            const section = make('section', 'settings-section');
            if (group.id === 'voice') section.classList.add('settings-voice-section');
            if (group.id === 'learning') section.classList.add('settings-learning-section');
            section.appendChild(make('h4', '', group.title));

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

        function applyAfterChange(field, checked) {
            const game = App.get('game');
            if (!state.get('gameActive')) return;
            if (field.after === 'refresh-labels') {
                if (game && typeof game.refreshAuxLabels === 'function') game.refreshAuxLabels();
            } else if (field.after === 'refresh-target') {
                if (!['static-order', 'build'].includes(state.get('currentMode'))) return;
                if (game && typeof game.updateTargetDisplay === 'function') game.updateTargetDisplay();
                if (checked) game?.showHint?.();
                else game?.hideHint?.();
            }
        }

        /** 用真实系统音色填充下拉框：自动（推荐） + 少量推荐音色。 */
        function populateVoiceSelect(selectEl, field) {
            if (!selectEl || !audio) return;
            const current = state.get(field.key);
            const allOptions = (typeof audio.getVoiceOptions === 'function')
                ? (audio.getVoiceOptions(field.lang) || []) : [];
            const choices = (typeof audio.getVoiceChoices === 'function')
                ? audio.getVoiceChoices(field.lang, current, _showAllVoices)
                : { options: allOptions, total: allOptions.length, recommendedCount: allOptions.length };
            const options = choices.options || [];

            selectEl.innerHTML = '';
            const auto = document.createElement('option');
            auto.value = '';
            auto.textContent = allOptions.length
                ? `自动（推荐：${allOptions[0].name}）`
                : '自动（系统默认）';
            selectEl.appendChild(auto);

            if (allOptions.length === 0) {
                const loading = document.createElement('option');
                loading.value = '__loading__';
                loading.textContent = '系统音色加载中…';
                loading.disabled = true;
                selectEl.appendChild(loading);
            } else {
                const seen = new Set();
                options.forEach((v, index) => {
                    if (!v || !v.name || seen.has(v.name)) return;
                    seen.add(v.name);
                    const opt = document.createElement('option');
                    opt.value = v.name;
                    const isCollapsedCurrent = !_showAllVoices
                        && current === v.name
                        && index >= choices.recommendedCount;
                    opt.textContent = isCollapsedCurrent ? `${v.name}（当前）` : v.name;
                    selectEl.appendChild(opt);
                });
            }

            // 已保存但列表里暂时没有（音色未加载 / 已卸载）：保留当前值，避免被重置
            if (current && !allOptions.some(v => v && v.name === current)) {
                const opt = document.createElement('option');
                opt.value = current;
                opt.textContent = `${current}（当前）`;
                selectEl.appendChild(opt);
            }

            selectEl.value = current || '';
            selectEl.onchange = () => {
                const value = selectEl.value === '__loading__' ? '' : selectEl.value;
                try {
                    state.savePref(field.key, value);
                } catch (err) {
                    console.error(err);
                    return;
                }
                if (audio && typeof audio.previewVoice === 'function') {
                    audio.previewVoice(field.previewLang, value);
                }
            };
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
                    input.checked = field.uiFlag === 'voiceShowAll'
                        ? _showAllVoices
                        : !!state.get(field.key);
                } else if (field.control === 'select') {
                    input.value = state.get(field.key) || (field.options && field.options[0] ? field.options[0].value : '');
                } else if (field.control === 'voice') {
                    populateVoiceSelect(input, field);
                }
            }));
        }

        function syncAll() {
            _instances.forEach((_, prefix) => sync(prefix));
        }

        /** 初始化：把同一份组件挂到主设置面板与暂停面板 */
        exports.init = function () {
            mount('settings-mount', '', { showNotes: true });
            mount('pause-settings-mount', 'pause-', { showNotes: false });
            if (audio && typeof audio.loadVoices === 'function') audio.loadVoices();
            if (audio && typeof audio.onVoicesChanged === 'function') {
                audio.onVoicesChanged(syncAll);
            }
        };

        exports.mount = mount;
        exports.sync = sync;
        exports.syncAll = syncAll;
    });
})();
