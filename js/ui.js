// ====== ui.js — DOM 操作、屏幕切换、设置面板 ======
(function () {
    'use strict';

    App.register('ui', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const config = App.get('config');
        const events = App.get('events');

        /** 屏幕切换 */
        exports.showScreen = function (id) {
            utils.qsa('.overlay, .settings-panel').forEach(el => el.classList.add('hidden'));
            utils.qsa('.screen').forEach(s => s.classList.remove('active'));
            const target = utils.$(id);
            if (target) target.classList.add('active');
            events.emit('screen:change', id);
        };

        /** 回到欢迎页 */
        exports.goHome = function () {
            state.set('language', null);
            state.set('currentTopic', null);
            exports.updateCoinDisplay();
            exports.showScreen('welcome-screen');
        };

        /** 选择语言后显示主题菜单 */
        const LEVEL_LABELS = ['入门', '进阶', '挑战', '高手', '大师'];
        function levelLabel(difficulty) {
            const idx = Math.max(0, Math.min(LEVEL_LABELS.length - 1, (Number(difficulty) || 1) - 1));
            return LEVEL_LABELS[idx];
        }

        exports.showLanguageMenu = function (lang) {
            state.set('language', lang);
            const title = utils.$('language-title');
            const topicGrid = utils.$('topic-grid');
            const tradSwitch = utils.$('trad-switch');
            const oldRank = utils.$('math-rank');
            if (oldRank && oldRank.parentNode) oldRank.parentNode.removeChild(oldRank);
            topicGrid.innerHTML = '';

            if (lang === 'en') {
                title.textContent = '🇬🇧 Choose a Topic';
                tradSwitch.classList.add('hidden');
            } else if (lang === 'math') {
                title.textContent = '🧮 选择数学关卡';
                tradSwitch.classList.add('hidden');
            } else {
                title.textContent = '🇨🇳 选择学习内容';
                tradSwitch.classList.remove('hidden');
                utils.$('trad-toggle').checked = state.get('tradMode');
                const tradLabel = utils.$('trad-label');
                if (tradLabel) tradLabel.textContent = state.get('tradMode') ? '繁体' : '简体';
            }

            // 主题来源：优先 DataLoader manifest（canonical id + key），种子 data.js 作 fallback 补充 items
            const seed = (window.topicsByLanguage || {})[lang] || [];
            let topics = seed;
            if (lang === 'math') {
                const math = App.get('math');
                topics = (math && typeof math.listTopics === 'function') ? math.listTopics() : [];
            } else if (window.DataLoader && typeof window.DataLoader.listTopics === 'function') {
                try {
                    const list = window.DataLoader.listTopics(lang) || [];
                    if (list.length) {
                        topics = list
                            .filter(t => !t.hiddenInMenu)
                            .map(t => {
                                const s = seed.find(x => x.id === (t.id || `${lang}-${t.key}`)) || {};
                                return {
                                    ...s, ...t,
                                    id: t.id || s.id || `${lang}-${t.key}`,
                                    key: t.key, lang: t.lang || lang,
                                    name: t.label || s.name || t.key,
                                    icon: t.icon || s.icon || '',
                                    emoji: t.emoji || s.emoji || '',
                                    type: t.playType || s.type,
                                    items: s.items || []
                                };
                            });
                    }
                } catch (e) { /* fallback seed */ }
            }

            // 数学段位条：只展示当前段位与累计正确率，不阻断任何关卡
            if (lang === 'math') {
                const rank = App.get('math')?.getRankInfo?.();
                if (rank && topicGrid.parentNode) {
                    const bar = document.createElement('div');
                    bar.id = 'math-rank';
                    bar.className = 'math-rank';
                    bar.innerHTML = `<span class="mr-icon">${rank.icon}</span>`
                        + `<span class="mr-name">${rank.name}</span>`
                        + `<span class="mr-meta">已答 ${rank.seen} 题 · 正确率 ${rank.accuracy}%</span>`;
                    topicGrid.parentNode.insertBefore(bar, topicGrid);
                }
            }

            const levels = config.LEVELS || [];
            // 组合成一个：每个主题一张卡；进游戏后用糖葫芦「🎚️级数」选择级别
            topics.forEach(topic => {
                const topicLevels = levels.filter(l => l.categoryId === topic.id);
                const entryLevel = topicLevels.find(l => (Number(l.difficulty) || 1) === 1) || topicLevels[0] || null;
                const levelCount = topicLevels.length || (topic.totalLevels || 1);
                const card = document.createElement('div');
                card.className = 'topic-card';
                // 有多级时提示“N 级”，但不拆成多张卡
                const badge = topic.badge
                    ? `<span class="topic-level" style="display:block;font-size:.72em;color:#FF7043;margin-top:3px;">${topic.badge}</span>`
                    : (levelCount > 1
                        ? `<span class="topic-level" style="display:block;font-size:.72em;color:#FF7043;margin-top:3px;">${levelCount} 级</span>`
                        : '');
                card.innerHTML = `<span class="topic-icon">${topic.icon}</span><span class="topic-name">${topic.name}${badge}</span>`;
                card.addEventListener('click', () => {
                    const game = App.get('game');
                    if (game && game.enterTopic) {
                        // 皮肤由 startGame 每次随机（飞机=sky 只是外观之一，不再绑定战斗机玩法）
                        game.enterTopic(topic, entryLevel);
                    } else {
                        console.error('游戏模块未就绪，无法开始游戏');
                    }
                });
                topicGrid.appendChild(card);
            });
            if (topics.length === 0) {
                console.warn(`语言 ${lang} 没有找到话题数据`);
            }

            exports.updateCoinDisplay();
            exports.showScreen('language-menu');
            events.emit('language:change', lang);
        };

        /** 更新当前激活屏幕里所有金币显示 */
        exports.updateCoinDisplay = function () {
            const active = document.querySelector('.screen.active');
            if (!active) return;
            const coinValue = state.get('coins');
            // 只更新数字节点，不能写 .coin-display 容器（会把图标和子节点一起清掉）
            ['welcome-coins', 'menu-coins', 'game-coins'].forEach(id => {
                const el = document.getElementById(id);
                if (el && active.contains(el)) el.textContent = coinValue;
            });
            active.querySelectorAll('.coin-value').forEach(el => { el.textContent = coinValue; });
        };

        /** 更新游戏内显示（目标进度）— 统一委托 utilsGame，避免双实现 */
        exports.updateGameDisplay = function () {
            const ug = App.get('utilsGame');
            if (ug && typeof ug.updateGameDisplay === 'function') return ug.updateGameDisplay();
            const total = state.get('targetTotal') || config.TARGET_TOTAL;
            const scoreEl = utils.$('game-score');
            const totalEl = utils.$('game-total');
            if (scoreEl) scoreEl.textContent = state.get('correctOnce');
            if (totalEl) totalEl.textContent = total;
        };

        /** 初始化 — 绑定一次性 DOM 事件 */
        exports.init = function () {
            // 欢迎屏
            const btnEn = document.getElementById('btn-en');
            const btnZh = document.getElementById('btn-zh');
            const btnMath = document.getElementById('btn-math');
            if (btnEn) btnEn.addEventListener('click', () => exports.showLanguageMenu('en'));
            if (btnZh) btnZh.addEventListener('click', () => exports.showLanguageMenu('zh'));
            if (btnMath) btnMath.addEventListener('click', () => exports.showLanguageMenu('math'));

            // 语言菜单的 🏠 首页按钮 → 回欢迎页（此前从未绑定，点击无反应）
            const btnHome = document.getElementById('btn-home-menu');
            if (btnHome) btnHome.addEventListener('click', exports.goHome);

            // 语言菜单里的 ⚙️ 设置浮按钮 → 打开设置面板
            const btnSettings = document.getElementById('btn-settings-from-menu');
            if (btnSettings) btnSettings.addEventListener('click', () => exports.openSettingsPanel());

            // 欢迎页的「家长设置」入口 → 打开同一个设置面板（无 topic 时开始按钮自动隐藏）
            const btnWelcomeSettings = document.getElementById('btn-settings-from-welcome');
            if (btnWelcomeSettings) btnWelcomeSettings.addEventListener('click', () => exports.openSettingsPanel());

            // 题面常显开关
            const hintToggle = document.getElementById('hint-toggle');
            if (hintToggle) {
                hintToggle.addEventListener('change', e => {
                    try {
                        state.savePref('showHintAlways', e.target.checked);
                        const game = App.get('game');
                        if (state.get('gameActive') && ['static-order', 'build'].includes(state.get('currentMode'))) {
                            game?.updateTargetDisplay?.();
                            if (e.target.checked) game?.showHint?.();
                            else game?.hideHint?.();
                        }
                    } catch (err) { console.error(err); }
                });
            }

            // 底部模式/速度按钮区域
            const modeBar = document.getElementById('mode-speed-bar');
            const modePanel = document.getElementById('mode-panel');
            const speedPanel = document.getElementById('speed-panel');
            const modeBtns = modeBar ? modeBar.querySelectorAll('.btn') : [];
            const modeOpts = modePanel ? modePanel.querySelectorAll('.mode-option') : [];
            const speedOpts = speedPanel ? speedPanel.querySelectorAll('.speed-option') : [];

            // 模式按钮：切换动态/静态并显示面板
            if (modeBtns.length > 0) {
                modeBtns.forEach(btn => {
                    btn.addEventListener('click', () => {
                        // 更新按钮选中状态
                        modeBtns.forEach(b => b.classList.remove('selected'));
                        btn.classList.add('selected');
                        const mode = btn.getAttribute('data-mode');
                        // 保存偏好并同步游戏内模式
                        try { state.savePref('playStyle', mode === 'dynamic' ? 'dynamic' : 'static'); } catch (err) { console.error(err); }
                        // 更新游戏内模式标识
                        if (App.get('game') && typeof App.get('game').setCurrentMode === 'function') {
                            App.get('game').setCurrentMode(mode);
                        }
                        // 切换显示的面板
                        const targetPanel = modePanel; // mode-panel always shows mode options
                        const speedTargetPanel = speedPanel;
                        // 隐藏速度面板（仅在点速度按钮时显示）
                        if (speedTargetPanel) speedTargetPanel.classList.remove('show');
                        // 显示模式面板
                        if (targetPanel) targetPanel.classList.add('show');
                    });
                });
            }

            // 模式面板选项：选择具体的玩法
            if (modeOpts.length > 0) {
                modeOpts.forEach(opt => {
                    opt.addEventListener('click', () => {
                        modeOpts.forEach(o => o.classList.remove('selected'));
                        opt.classList.add('selected');
                        const target = opt.getAttribute('data-target');
                        // 关闭模式面板
                        if (modePanel) modePanel.classList.remove('show');
                        // 这里可以根据 target 触发相应的游戏模式切换
                        // 暂时只记录选择，实际玩法切换由 game.js 处理
                        console.log('Selected mode:', target);
                    });
                });
            }

            // 速度按钮：选择等级
            if (speedOpts.length > 0) {
                speedOpts.forEach(opt => {
                    opt.addEventListener('click', () => {
                        speedOpts.forEach(o => o.classList.remove('selected'));
                        opt.classList.add('selected');
                        const level = opt.getAttribute('data-level');
                        // 关闭速度面板
                        if (speedPanel) speedPanel.classList.remove('show');
                        // 保存速度级别偏好
                        try { state.savePref('speedLevel', Number(level)); } catch (err) { console.error(err); }
                        // 更新速度面板显示
                        if (speedOpts[0]) speedOpts[0].textContent = level + ' 级';
                        console.log('Selected speed level:', level);
                    });
                });
            }

            // 辅助显示开关：学单词中文释义 / 中文拼音
            const bindAuxToggle = (id, key) => {
                const el = document.getElementById(id);
                if (el) el.addEventListener('change', e => {
                    try { state.savePref(key, e.target.checked); } catch (err) { console.error(err); }
                    // 已开局时立即刷新场上泡泡的标签，无需重开
                    if (state.get('gameActive')) {
                        App.get('game')?.refreshAuxLabels?.();
                    }
                });
            };
            bindAuxToggle('word-zh-toggle', 'showWordZh');
            bindAuxToggle('pinyin-toggle', 'showPinyin');

            // 玩法选择（随机 / 锁定某玩法 / 仅经典）
            const variantSelect = document.getElementById('variant-select');
            if (variantSelect) {
                variantSelect.addEventListener('change', e => {
                    try { state.savePref('playVariant', e.target.value); } catch (err) { console.error(err); }
                });
            }

            // 静态拼句操作方式已移到游戏内右下角的「呈现方式」控件

            // 设置面板关闭按钮 → 按来源恢复（游戏中被设置暂停的，关闭后继续）
            const btnCloseSettings = document.getElementById('btn-close-settings');
            if (btnCloseSettings) btnCloseSettings.addEventListener('click', exports.closeSettingsPanel);

            // 简繁体切换
            const tradToggle = utils.$('trad-toggle');
            if (tradToggle) {
                tradToggle.addEventListener('change', e => {
                    try { state.savePref('tradMode', e.target.checked); } catch (err) { console.error(err); }
                    const tradLabel = utils.$('trad-label');
                    if (tradLabel) tradLabel.textContent = e.target.checked ? '繁体' : '简体';
                });
            }

            // 设置按钮（菜单里的浮动按钮）
            const showSettingsBtn = document.querySelector('[onclick="showSettingsFromMenu()"]');
            // 兼容 onclick 字符串 — 直接 removeAttribute 然后重绑
            document.querySelectorAll('[onclick]').forEach(el => {
                const handler = el.getAttribute('onclick');
                el.removeAttribute('onclick');
                if (handler.includes('goHome')) {
                    el.addEventListener('click', exports.goHome);
                } else if (handler.includes('showLanguageMenu')) {
                    const match = handler.match(/'([a-z]+)'/);
                    if (match) el.addEventListener('click', () => exports.showLanguageMenu(match[1]));
                } else if (handler.includes('showSettingsFromMenu')) {
                    el.addEventListener('click', exports.openSettingsPanel);
                } else if (handler.includes('startGame')) {
                    el.addEventListener('click', () => App.get('game').startGame());
                } else if (handler.includes('togglePause')) {
                    el.addEventListener('click', () => App.get('game').togglePause());
                } else if (handler.includes('exitGame')) {
                    el.addEventListener('click', () => App.get('game').exitGame());
                } else if (handler.includes('replayTarget')) {
                    el.addEventListener('click', () => App.get('game').replayTarget());
                }
            });

            // 事件订阅：金币变化自动更新 UI
            events.on('coins:change', exports.updateCoinDisplay);

            state.applyScales();
            App.get('audio').loadVoices();
        };

        /** 标记本次设置面板是否由「游戏中打开」触发暂停，关闭时据此恢复 */
        let _settingsPausedGame = false;
        let _voiceUnsub = null;
        let _pauseVoiceUnsub = null;

        /**
         * 用真实系统音色填充下拉框：自动（推荐） + 该语言下浏览器实际暴露的 voice。
         * 只有 1 个音色时也如实显示，不再用「老师/妈妈/爷爷」等实际上同音色的假选项。
         */
        function populateVoiceSelect(selectEl, langPrefix, current, onChange) {
            if (!selectEl) return;
            const audio = App.get('audio');
            const options = (audio && typeof audio.getVoiceOptions === 'function')
                ? (audio.getVoiceOptions(langPrefix) || []) : [];

            selectEl.innerHTML = '';
            const auto = document.createElement('option');
            auto.value = '';
            auto.textContent = options.length
                ? `自动（推荐：${options[0].name}）`
                : '自动（系统默认）';
            selectEl.appendChild(auto);

            if (options.length === 0) {
                const loading = document.createElement('option');
                loading.value = '__loading__';
                loading.textContent = '系统音色加载中…';
                loading.disabled = true;
                selectEl.appendChild(loading);
            } else {
                const seen = new Set();
                options.forEach(v => {
                    if (!v || !v.name || seen.has(v.name)) return;
                    seen.add(v.name);
                    const opt = document.createElement('option');
                    opt.value = v.name;
                    opt.textContent = v.name;
                    selectEl.appendChild(opt);
                });
            }

            // 已保存但列表里暂时没有（音色未加载 / 已卸载）：保留当前值，避免被重置
            if (current && !options.some(v => v && v.name === current)) {
                const opt = document.createElement('option');
                opt.value = current;
                opt.textContent = `${current}（当前）`;
                selectEl.appendChild(opt);
            }

            selectEl.value = current || '';
            selectEl.onchange = () => {
                const value = selectEl.value === '__loading__' ? '' : selectEl.value;
                try { onChange(value); } catch (err) { console.error(err); }
            };
        }

        /** 打开设置面板（菜单里的那个 settings-panel）— 进入即暂停 */
        exports.openSettingsPanel = function () {
            const panel = utils.$('settings-panel');
            if (!panel) return;

            const game = App.get('game');
            const shouldPause = !!(state.get('gameActive') && !state.get('paused'));
            if (shouldPause && game && game.pauseForSettings) game.pauseForSettings();
            _settingsPausedGame = shouldPause;

            const bindSlider = (slider, key, labelId, applyScales) => {
                if (!slider) return;
                slider.value = state.get(key);
                const label = utils.$(labelId);
                if (label) label.textContent = state.getSettingLabel(key, state.get(key));
                slider.oninput = e => {
                    const v = parseInt(e.target.value, 10);
                    try {
                        state.savePref(key, v);
                    } catch (err) {
                        console.error(err);
                        return;
                    }
                    if (applyScales) state.applyScales();
                    if (label) label.textContent = state.getSettingLabel(key, v);
                };
            };
            bindSlider(utils.$('count-slider'), 'itemCount', 'count-value', false);
            bindSlider(utils.$('speed-slider'), 'speedLevel', 'speed-value', false);
            bindSlider(utils.$('font-slider'), 'fontScaleValue', 'font-value', true);
            bindSlider(utils.$('emoji-slider'), 'emojiScaleValue', 'emoji-value', true);

            // 真实系统音色：中文 / 英文分开选择；空值 = 自动（推荐）
            const audio = App.get('audio');
            const populateVoices = () => {
                populateVoiceSelect(utils.$('voice-select'), 'zh', state.get('voiceZhName'), value => {
                    try { state.savePref('voiceZhName', value); } catch (err) { console.error(err); return; }
                    if (audio) audio.previewVoice('zh-CN', value);
                });
                populateVoiceSelect(utils.$('voice-en-select'), 'en', state.get('voiceEnName'), value => {
                    try { state.savePref('voiceEnName', value); } catch (err) { console.error(err); return; }
                    if (audio) audio.previewVoice('en-US', value);
                });
            };
            if (audio) {
                if (_voiceUnsub) { _voiceUnsub(); _voiceUnsub = null; }
                audio.loadVoices();
                populateVoices();
                _voiceUnsub = audio.onVoicesChanged(populateVoices) || null;
            }

            // 同步题面常显开关
            const hintToggle = utils.$('hint-toggle');
            if (hintToggle) hintToggle.checked = !!state.get('showHintAlways');

            // 同步玩法选择
            const variantSelect = utils.$('variant-select');
            if (variantSelect) variantSelect.value = state.get('playVariant') || 'random';

            // 同步辅助显示开关
            const wordZhToggle = utils.$('word-zh-toggle');
            if (wordZhToggle) wordZhToggle.checked = state.get('showWordZh') !== false;
            const pinyinToggle = utils.$('pinyin-toggle');
            if (pinyinToggle) pinyinToggle.checked = state.get('showPinyin') !== false;

            // 只有已经选好主题（currentTopic 有 items）时「开始游戏」才有意义；
            // 从欢迎页打开设置时隐藏它，避免无 topic 时误点跳回英文菜单。
            const startBtn = utils.$('btn-start-from-settings');
            if (startBtn) {
                const topic = state.get('currentTopic');
                const canStart = !!(topic && topic.items && state.get('gameActive') === false);
                startBtn.classList.toggle('hidden', !canStart);
            }

            panel.classList.remove('hidden');
        };

        /** 关闭设置面板 — 若是设置触发的暂停，关闭后恢复；否则只隐藏 */
        exports.closeSettingsPanel = function () {
            if (_voiceUnsub) { _voiceUnsub(); _voiceUnsub = null; }
            utils.$('settings-panel')?.classList.add('hidden');
            if (_settingsPausedGame) {
                const game = App.get('game');
                if (game && game.resumeFromSettings) game.resumeFromSettings();
            }
            _settingsPausedGame = false;
        };

        /** 新开一局时清除「设置触发暂停」标记，避免旧来源误恢复 */
        exports.cancelSettingsPause = function () {
            _settingsPausedGame = false;
        };

        /** 暂停面板里的实时设置 — 同步 state 值；不打开通用 settings-panel */
        exports.openGameSettings = function () {
            const pairs = [
                ['pause-count-slider', 'itemCount', 'pause-count-value'],
                ['pause-speed-slider', 'speedLevel', 'pause-speed-value'],
                ['pause-font-slider', 'fontScaleValue', 'pause-font-value'],
                ['pause-emoji-slider', 'emojiScaleValue', 'pause-emoji-value']
            ];
            pairs.forEach(([sliderId, key, labelId]) => {
                const slider = utils.$(sliderId);
                if (slider) slider.value = state.get(key);
                const label = utils.$(labelId);
                if (label) label.textContent = state.getSettingLabel(key, state.get(key));
            });

            // 暂停面板同样使用真实系统音色（中文 / 英文分开）
            const audio = App.get('audio');
            const populatePauseVoices = () => {
                populateVoiceSelect(utils.$('pause-voice-select'), 'zh', state.get('voiceZhName'), value => {
                    try { state.savePref('voiceZhName', value); } catch (err) { console.error(err); return; }
                    if (audio) audio.previewVoice('zh-CN', value);
                });
                populateVoiceSelect(utils.$('pause-voice-en-select'), 'en', state.get('voiceEnName'), value => {
                    try { state.savePref('voiceEnName', value); } catch (err) { console.error(err); return; }
                    if (audio) audio.previewVoice('en-US', value);
                });
            };
            if (audio) {
                if (_pauseVoiceUnsub) { _pauseVoiceUnsub(); _pauseVoiceUnsub = null; }
                audio.loadVoices();
                populatePauseVoices();
                _pauseVoiceUnsub = audio.onVoicesChanged(populatePauseVoices) || null;
            }
        };

        // 兼容旧全局 — 原代码有引用 goHome / showLanguageMenu / openSettingsPanel
        window.goHome = exports.goHome;
        window.showLanguageMenu = exports.showLanguageMenu;
        window.showSettingsFromMenu = exports.openSettingsPanel;

    });
})();
