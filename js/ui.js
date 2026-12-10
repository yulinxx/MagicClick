// ====== ui.js — DOM 操作、屏幕切换、设置面板 ======
(function () {
    'use strict';

    App.register('ui', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const config = App.get('config');
        const events = App.get('events');
        const levelService = App.get('levels');
        const visuals = App.get('visuals');
        const content = App.get('content');

        /** 屏幕切换 */
        exports.showScreen = function (id) {
            utils.qsa('.overlay, .settings-panel').forEach(el => el.classList.add('hidden'));
            utils.qsa('.screen').forEach(s => s.classList.remove('active'));
            const target = utils.$(id);
            if (target) target.classList.add('active');
            events.emit(events.EVENTS.SCREEN_CHANGE, id);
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
                title.textContent = '📘 Choose a Topic';
                tradSwitch.classList.add('hidden');
            } else if (lang === 'math') {
                title.textContent = '🔢 选择数学关卡';
                tradSwitch.classList.add('hidden');
            } else {
                title.textContent = '📚 选择学习内容';
                tradSwitch.classList.remove('hidden');
                utils.$('trad-toggle').checked = state.get('tradMode');
                const tradLabel = utils.$('trad-label');
                if (tradLabel) tradLabel.textContent = state.get('tradMode') ? '繁体' : '简体';
            }

            // 主题来源：内容仓库统一提供（manifest 为准，种子 data.js 作 fallback 补充 items）
            let topics = [];
            if (lang === 'math') {
                const math = App.get('math');
                topics = (math && typeof math.listTopics === 'function') ? math.listTopics() : [];
            } else {
                topics = content.repository.menuTopics(lang);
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
            // hiddenInMenu 只隐藏入口，不删除主题、题库或直接进入能力；
            // 在最终渲染处统一过滤，覆盖 DataLoader / seed / math 等来源。
            const visibleTopics = topics.filter(topic => !topic.hiddenInMenu);
            if (lang === 'zh') {
                // 学拼音放在中文首页首位；排序稳定，其它主题保持原有顺序。
                visibleTopics.sort((a, b) => {
                    const ap = a.id === 'zh-pinyin' || a.key === 'pinyin' || a.name === '学拼音' ? 0 : 1;
                    const bp = b.id === 'zh-pinyin' || b.key === 'pinyin' || b.name === '学拼音' ? 0 : 1;
                    return ap - bp;
                });
            }
            visibleTopics
                .forEach(topic => {
                    const entryLevel = levelService.entryLevelFor(topic);
                    const card = document.createElement('div');
                    card.className = 'topic-card';
                    // 卡片只显示图标 + 主题名；级数在进入关卡后的「🎚️级数」中选择。
                    card.innerHTML = `<span class="topic-icon">${visuals.renderCarrier(topic.icon)}</span><span class="topic-name">${topic.name}</span>`;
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
            events.emit(events.EVENTS.LANGUAGE_CHANGE, lang);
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

        // ================================================================
        //  游戏内级数选择器（纯 UI 层：从 game.js 搬出）
        //  只负责渲染与弹出；切换动作通过 App.get('game') 回调触发。
        // ================================================================
        let _levelSwitchEl = null;
        let _levelToastTimer = null;
        let _switchBarEl = null;

        /** 级数 / 玩法两个开关共用一行浮条，避免各自 fixed 互相遮挡 */
        exports.ensureSwitchBar = function () {
            if (_switchBarEl && _switchBarEl.isConnected) return _switchBarEl;
            const bar = document.createElement('div');
            bar.id = 'game-switches';
            (utils.$('game-screen') || document.body).appendChild(bar);
            _switchBarEl = bar;
            return bar;
        };

        function ensureLevelSwitch() {
            if (_levelSwitchEl && _levelSwitchEl.isConnected) return _levelSwitchEl;
            const wrap = document.createElement('div');
            wrap.id = 'level-switch';
            wrap.style.cssText = [
                'display:none',
                'align-items:center',
                'gap:4px',
                'padding:4px',
                'border-radius:999px',
                'background:rgba(255,255,255,.94)',
                'border:2px solid rgba(255,255,255,.9)',
                'box-shadow:0 6px 16px rgba(140,110,85,.18)'
            ].join(';');
            exports.ensureSwitchBar().appendChild(wrap);
            _levelSwitchEl = wrap;
            return wrap;
        }

        /** 收起级数弹层 */
        exports.closeLevelPicker = function () {
            document.getElementById('level-picker-overlay')?.remove();
        };

        /** 收起玩法弹层：只隐藏不移除（切换玩法会重开本局并重建开关） */
        exports.closeStylePicker = function () {
            const pop = document.getElementById('style-picker-overlay');
            if (pop) pop.style.display = 'none';
        };

        /** 糖葫芦样式级数选择：一根竖杆串起 N 个级数 + 随机；**原位置弹出** + 动态效果 */
        function ensureLevelPopStyle() {
            if (document.getElementById('level-pop-style')) return;
            const st = document.createElement('style');
            st.id = 'level-pop-style';
            st.textContent = '@keyframes levelPop{0%{opacity:0;transform:translateY(8px) scale(.92)}100%{opacity:1;transform:translateY(0) scale(1)}}';
            document.head.appendChild(st);
        }

        function openLevelPicker(topic, options, current, anchor) {
            exports.closeLevelPicker();
            exports.closeStylePicker();
            ensureLevelPopStyle();
            const host = anchor || (utils.$('game-screen') || document.body);
            // 年年级数有 10 档 + 随机，默认尺寸会超出手机一屏、随机档要滚动才看得到；
            // 档位多时整体收紧，保证 12 个珠子连同随机档一次看全。
            const compact = options.length > 8;

            // 原位置弹出（贴着「级数」按钮），不再切到屏幕中间
            const pop = document.createElement('div');
            pop.id = 'level-picker-overlay';
            pop.style.cssText = [
                'position:absolute','bottom:calc(100% + 8px)','right:0','z-index:400',
                'background:#fff','border-radius:18px',compact ? 'padding:9px 10px 10px' : 'padding:12px 14px 14px',
                'max-height:78vh','overflow-y:auto','box-shadow:0 12px 32px rgba(0,0,0,.25)',
                'min-width:150px','max-width:min(92vw,260px)',
                'animation:levelPop .22s cubic-bezier(.34,1.56,.64,1)'
            ].join(';');

            const title = document.createElement('div');
            title.textContent = '选择级数';
            title.style.cssText = 'font-weight:800;color:#8C7A6D;text-align:center;margin-bottom:8px;';
            pop.appendChild(title);

            // 糖葫芦串：竖杆 + 圆珠；档位很多时改成两列网格，
            // 保证幼儿园→初三 + 随机在手机一屏内全部可见，不用滚动。
            const useGrid = compact && options.length > 8;
            const skewer = document.createElement('div');
            skewer.style.cssText = useGrid
                ? 'position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;padding:2px 0;'
                : `position:relative;display:flex;flex-direction:column;align-items:center;gap:${compact ? 4 : 8}px;padding:4px 0;`;
            if (!useGrid) {
                const stick = document.createElement('div');
                stick.style.cssText = 'position:absolute;top:0;bottom:0;left:50%;width:4px;transform:translateX(-50%);background:#D9B89C;border-radius:2px;';
                skewer.appendChild(stick);
            }

            const doSwitch = (opt) => {
                const targetId = opt.random ? `${topic.id}-lv0-random` : (opt.level && opt.level.levelId);
                if (!opt.random && state.get('currentLevelId') === targetId) { exports.closeLevelPicker(); return; }
                const game = App.get('game');
                if (game && typeof game.enterTopic === 'function') {
                    game.enterTopic(topic, opt.level, !!state.get('fighterMode'));
                }
                exports.showLevelToast(`已切换到${opt.label}，重新开始本关`);
                exports.closeLevelPicker();
            };

            options.forEach((opt) => {
                const berry = document.createElement('button');
                berry.type = 'button';
                const targetId = opt.random ? `${topic.id}-lv0-random` : (opt.level && opt.level.levelId);
                const active = !!targetId && current === targetId;
                berry.textContent = opt.label;
                berry.style.cssText = [
                    'position:relative','z-index:1',useGrid ? 'width:100%' : 'width:96px',compact ? 'height:30px' : 'height:44px','border-radius:999px','cursor:pointer',
                    compact ? 'border:2px solid #fff' : 'border:3px solid #fff',
                    'font-weight:800',compact ? 'font-size:.78rem' : 'font-size:.92rem','white-space:nowrap',
                    'box-shadow:0 3px 8px rgba(0,0,0,.15)',
                    active ? 'background:linear-gradient(135deg,#FF9AA6,#FFB07E);color:var(--ink-on-light);' : 'background:#FFF3CD;color:var(--ink-on-light);',
                    (opt.random && !useGrid) ? (compact ? 'margin-top:3px;' : 'margin-top:6px;') : ''
                ].join(';');
                berry.addEventListener('click', (e) => { e.stopPropagation(); doSwitch(opt); });
                skewer.appendChild(berry);
            });
            pop.appendChild(skewer);

            // 每个级数可单独覆盖提示淡化效果；inherit = 跟随全局。
            if (options.length) {
                const hints = App.get('hints') || {};
                const effectModes = hints.HINT_EFFECT_MODES || ['off', 'hide-text', 'translucent'];
                const choices = [
                    { value: 'inherit', label: '跟随全局' },
                    { value: 'off', label: '📌 不自动淡化' },
                    { value: 'hide-text', label: '✨ 只消失文字' },
                    { value: 'translucent', label: '🌫️ 变半透明' }
                ].filter(choice => choice.value === 'inherit' || effectModes.includes(choice.value));
                const details = document.createElement('details');
                details.className = 'hint-effect-levels';
                const summary = document.createElement('summary');
                summary.textContent = '本级别提示效果';
                details.appendChild(summary);

                options.forEach((opt, i) => {
                    const id = opt.random
                        ? `${topic.id}-lv0-random`
                        : (opt.level && opt.level.levelId);
                    if (!id) return;
                    const row = document.createElement('label');
                    row.className = 'hint-effect-level-row';
                    const name = document.createElement('span');
                    name.textContent = opt.label || `第${i + 1}级`;
                    const select = document.createElement('select');
                    select.className = 'hint-effect-level-select';
                    select.dataset.levelId = id;
                    choices.forEach(choice => {
                        const option = document.createElement('option');
                        option.value = choice.value;
                        option.textContent = choice.label;
                        select.appendChild(option);
                    });
                    select.value = (hints.getHintEffectOverride && hints.getHintEffectOverride(id)) || 'inherit';
                    select.addEventListener('click', e => e.stopPropagation());
                    select.addEventListener('change', e => {
                        e.stopPropagation();
                        if (hints.setHintEffectOverride) hints.setHintEffectOverride(id, select.value === 'inherit' ? null : select.value);
                        if (state.get('currentLevelId') === id) hints.showHint?.();
                    });
                    row.appendChild(name);
                    row.appendChild(select);
                    details.appendChild(row);
                });
                pop.appendChild(details);
            }

            // 档位多时弹层已贴近底部控件，关闭按钮会被遮住；此时点弹层外关闭即可
            if (!compact) {
                const closeBtn = document.createElement('button');
                closeBtn.type = 'button';
                closeBtn.textContent = '关闭';
                closeBtn.style.cssText = 'margin-top:10px;width:100%;padding:7px;border:0;border-radius:10px;background:#F0E6DC;color:#8C7A6D;font-weight:700;cursor:pointer;';
                closeBtn.addEventListener('click', (e) => { e.stopPropagation(); exports.closeLevelPicker(); });
                pop.appendChild(closeBtn);
            }

            host.appendChild(pop);
            // 点外部关闭
            setTimeout(() => {
                const onDoc = (ev) => { if (!pop.contains(ev.target)) exports.closeLevelPicker(); };
                document.addEventListener('click', onDoc, { once: true });
            }, 0);
        }

        /** 底部胶囊提示（切换级数 / 玩法后 1.5s 淡出） */
        exports.showLevelToast = function (text) {
            let el = utils.$('level-switch-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'level-switch-toast';
                el.style.cssText = [
                    'position:fixed',
                    'left:50%',
                    'bottom:calc(env(safe-area-inset-bottom, 0px) + 112px)',
                    'transform:translateX(-50%)',
                    'z-index:180',
                    'padding:8px 16px',
                    'border-radius:999px',
                    'background:rgba(255,255,255,0.95)',
                    'color:#F2555F',
                    'border:2px solid #fff',
                    'box-shadow:0 8px 20px rgba(140,110,85,0.18)',
                    'font-size:0.92rem',
                    'font-weight:700',
                    'pointer-events:none',
                    'opacity:0',
                    'transition:opacity .2s ease'
                ].join(';');
                (utils.$('game-screen') || document.body).appendChild(el);
            }
            el.textContent = text;
            el.style.opacity = '1';
            if (_levelToastTimer) clearTimeout(_levelToastTimer);
            _levelToastTimer = setTimeout(() => { el.style.opacity = '0'; }, 1500);
        };

        /** 同步「🎚️ 级数」按钮；由 game 在进入关卡时调用 */
        exports.syncLevelSwitch = function () {
            const wrap = ensureLevelSwitch();
            const topic = state.get('currentTopic');
            const options = topic ? levelService.optionsFor(topic) : [];
            const realCount = options.filter(o => !o.random).length;
            const gameScreen = utils.$('game-screen');
            // 像学字母（26 字母）这种单级/数量少的主题：不分级、不显示级数选择
            if (realCount <= 1) {
                wrap.style.display = 'none';
                gameScreen?.classList.remove('has-level-switch');
                return;
            }
            const current = state.get('currentLevelId');
            wrap.innerHTML = '';
            // 按钮上直接显示当前档位（年级名 / 第 N 级 / 随机），
            // 让家长一眼看到「级数」确实存在且当前选的是哪一级。
            const currentOpt = options.find(o => (o.random ? `${topic.id}-lv0-random` : (o.level && o.level.levelId)) === current);
            let shortLabel = '';
            if (currentOpt) {
                if (currentOpt.random) {
                    shortLabel = '随机';
                } else {
                    const name = String(currentOpt.label || '').trim();
                    const n = Number(currentOpt.level && (currentOpt.level.manifestLevel || currentOpt.level.difficulty)) || 0;
                    shortLabel = name && name.length <= 5 ? name : (n ? '第' + n + '级' : '');
                }
            }
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'hud-pill level-trigger';
            trigger.title = '选择级数';
            trigger.setAttribute('aria-label', '选择级数');
            trigger.appendChild(document.createTextNode('🎚️'));
            // 始终保留「级数」二字：矮屏隐藏当前档位时也不会只剩一个容易忽略的图标
            const textLabel = document.createElement('span');
            textLabel.className = 'level-text-label';
            textLabel.textContent = ' 级数';
            trigger.appendChild(textLabel);
            if (shortLabel) {
                // 短横屏（max-height:430px）用 CSS 隐藏当前档位，只保留「🎚️ 级数」
                const lbl = document.createElement('span');
                lbl.className = 'level-current-label';
                lbl.textContent = '·' + shortLabel;
                trigger.appendChild(lbl);
            }
            trigger.addEventListener('click', (e) => { e.stopPropagation(); openLevelPicker(topic, options, current, wrap); });
            wrap.appendChild(trigger);
            wrap.style.display = 'flex';
            gameScreen?.classList.add('has-level-switch');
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

            // 结算页也保留设置入口：所有玩家页面都能打开同一份设置，值全局同步
            const btnEndSettings = document.getElementById('btn-settings-from-end');
            if (btnEndSettings) btnEndSettings.addEventListener('click', () => exports.openSettingsPanel());

            // 题面常显 / 辅助显示 / 玩法选择等设置项由 settings-ui.js 统一绑定，
            // 这里只保留菜单自身的导航与游戏内模式条。

            // 底部动态 / 静态开关（唯一入口；玩法与级数由 game.js 的浮钮负责）
            const modeBar = document.getElementById('mode-speed-bar');
            const modeBtns = modeBar ? modeBar.querySelectorAll('.btn[data-mode]') : [];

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

            // 近义词 / 反义词专用切换
            const pairRelationBtns = modeBar ? modeBar.querySelectorAll('#pair-relation-switch .btn') : [];
            pairRelationBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const relation = btn.getAttribute('data-pair-relation');
                    const game = App.get('game');
                    if (game && typeof game.setPairRelation === 'function') game.setPairRelation(relation);
                });
            });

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
            events.on(events.EVENTS.COINS_CHANGE, exports.updateCoinDisplay);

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
