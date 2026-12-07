// ====== ui.js — DOM 操作、屏幕切换、设置面板 ======
(function () {
    'use strict';

    App.register('ui', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const config = App.get('config');
        const events = App.get('events');
        const levelService = App.get('levels');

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
        exports.showLanguageMenu = function (lang) {
            state.set('language', lang);
            const title = utils.$('language-title');
            const topicGrid = utils.$('topic-grid');
            const tradSwitch = utils.$('trad-switch');
            const oldRank = utils.$('math-rank');
            if (oldRank && oldRank.parentNode) oldRank.parentNode.removeChild(oldRank);
            topicGrid.innerHTML = '';

            if (lang === 'en') {
                title.textContent = '🔤 Choose a Topic';
                tradSwitch.classList.add('hidden');
            } else if (lang === 'math') {
                title.textContent = '🧮 选择数学关卡';
                tradSwitch.classList.add('hidden');
            } else {
                title.textContent = '🏮 选择学习内容';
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

            // 组合成一个：每个主题一张卡；进游戏后用糖葫芦「🎚️级数」选择级别
            topics.forEach(topic => {
                const levelOptions = levelService.optionsFor(topic);
                const entryLevel = levelService.entryLevelFor(topic);
                const levelCount = levelOptions.filter(o => !o.random).length || (topic.totalLevels || 1);
                const card = document.createElement('div');
                card.className = 'topic-card';
                // 有多级时提示级数；年级词池直接显示「幼儿园→初三」，一眼能看到各级都在
                const manifestLevels = Array.isArray(topic.levels) ? topic.levels : [];
                // 年级范围：词池用 sliceTo，单词/句子/拼词语用独立年级文件；
                // 字母/拼音/数字这类技能阶梯也会带 grade 标签。
                const isGraded = manifestLevels.length > 1
                    && manifestLevels.some(l => l && (l.sliceTo != null || l.grade));
                const gradeOf = lv => String(lv && (lv.grade || lv.name || lv.anchor) || '').trim();
                const firstName = isGraded ? gradeOf(manifestLevels[0]) : '';
                const lastName = isGraded ? gradeOf(manifestLevels[manifestLevels.length - 1]) : '';
                const levelBadge = (isGraded && firstName && lastName)
                    ? `${firstName}→${lastName}`
                    : `${levelCount} 级`;
                const badge = topic.badge
                    ? `<span class="topic-level" style="display:block;font-size:.72em;color:#FF7043;margin-top:3px;">${topic.badge}</span>`
                    : (levelCount > 1
                        ? `<span class="topic-level" style="display:block;font-size:.72em;color:#FF7043;margin-top:3px;">${levelBadge}</span>`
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

            // 题面常显 / 辅助显示 / 玩法选择等设置项由 settings-ui.js 统一绑定，
            // 这里只保留菜单自身的导航与游戏内模式条。

            // 底部动态 / 静态开关（唯一入口；玩法与级数由 game.js 的浮钮负责）
            const modeBar = document.getElementById('mode-speed-bar');
            const modeBtns = modeBar ? modeBar.querySelectorAll('.btn') : [];

            if (modeBtns.length > 0) {
                modeBtns.forEach(btn => {
                    btn.addEventListener('click', () => {
                        const mode = btn.getAttribute('data-mode');
                        const game = App.get('game');
                        if (game && typeof game.setCurrentMode === 'function') {
                            game.setCurrentMode(mode);
                        } else {
                            try { state.savePref('playStyle', mode === 'dynamic' ? 'dynamic' : 'static'); } catch (err) { console.error(err); }
                        }
                    });
                });
            }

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
            App.get('settingsUI').init();
        };

        /** 标记本次设置面板是否由「游戏中打开」触发暂停，关闭时据此恢复 */
        let _settingsPausedGame = false;

        /** 打开设置面板（菜单里的那个 settings-panel）— 进入即暂停 */
        exports.openSettingsPanel = function () {
            const panel = utils.$('settings-panel');
            if (!panel) return;

            const game = App.get('game');
            const shouldPause = !!(state.get('gameActive') && !state.get('paused'));
            if (shouldPause && game && game.pauseForSettings) game.pauseForSettings();
            _settingsPausedGame = shouldPause;

            // 与暂停面板共用 settings-ui：事件在初始化时只绑定一次，这里仅同步 state 值
            App.get('settingsUI').sync('');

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

        /** 暂停面板里的实时设置 — 与主设置面板共用 settings-ui，只换实例前缀 */
        exports.openGameSettings = function () {
            App.get('settingsUI').sync('pause-');
        };

        // 兼容旧全局 — 原代码有引用 goHome / showLanguageMenu / openSettingsPanel
        window.goHome = exports.goHome;
        window.showLanguageMenu = exports.showLanguageMenu;
        window.showSettingsFromMenu = exports.openSettingsPanel;

    });
})();
