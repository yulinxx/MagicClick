// ====== game.js — 核心游戏状态机（协调者版）======
// 负责游戏流程控制、状态协调和 UI 更新
// 具体的模式处理、计分等由 modes.js 和 utilsGame.js 处理

(function () {
    'use strict';

    App.register('game', function (exports, App) {
        const utils = App.get('utils');
        const config = App.get('config');
        const state = App.get('state');
        const events = App.get('events');
        const spawn = App.get('spawn');
        const effects = App.get('effects');
        const audio = App.get('audio');
        const ui = App.get('ui');
        const modes = App.get('modes');
        const utilsGame = App.get('utilsGame');
        const fighter = App.get('fighter');   // 🆕 补加载

        let _currentTarget = null;
        let _hintTimer = null;
        let _locked = false;   // 答对后锁定，等待下一题，防止重复计分
        let _selectedLevelId = null;   // 菜单选中的关卡档位（拼音/汉字等有多个档位时使用）
        let _wrongClicks = 0;          // 本局点错次数 — 只统计主动点错，漏点不计入星级
        let _recentTargetTexts = [];   // 最近出过的目标文本（题目级去重窗口，按文本而非对象）

        // ===== 会话令牌：换局/退出递增，所有延迟任务据此失效 =====
        let _session = 0;
        const _deferredTasks = [];   // 暂停期间到期的任务，恢复后统一执行
        const _hitAnims = new Set(); // 命中放大/淡出的 WAAPI 动画（暂停时统一冻结）
        const _poppedEls = new WeakSet(); // 正在播放命中反馈的元素

        /** 开新会话：旧定时器全部失效，积压任务清空，命中反馈残留节点一并移除 */
        function newSession() {
            _session++;
            _deferredTasks.length = 0;
            utils.qsa('.hit-popping').forEach(n => n.remove());
            _hitAnims.clear();
        }

        /**
         * 统一的延迟任务入口：换局/退出后丢弃；暂停时积压到恢复后执行。
         * 避免各业务函数各自补 if (paused) return 而漏掉切题、朗读等异步路径。
         */
        exports.runWhenActive = function (fn, delay) {
            const session = _session;
            return setTimeout(() => {
                if (session !== _session) return;
                if (!state.get('gameActive')) return;
                if (state.get('paused')) {
                    if (!_deferredTasks.some(t => t.fn === fn)) _deferredTasks.push({ fn });
                    return;
                }
                fn();
            }, delay || 0);
        };

        /** 恢复时执行暂停期间积压的切题/朗读任务 */
        function flushDeferredTasks() {
            const tasks = _deferredTasks.splice(0);
            tasks.forEach(t => {
                if (state.get('gameActive') && !state.get('paused')) t.fn();
            });
        }

        /** 锁定当前题（答对 / 结算 / 跳过时） */
        exports.lockCurrentTarget = function () { _locked = true; };
        /** 是否正在切换到下一题（锁定中） */
        exports.isLocked = function () { return _locked; };

        /** 显示左上角提示词，2 秒后自动隐藏；下次播报时再出来 */
        function showHintTemporarily() {
            const td = utils.$('target-display');
            if (!td) return;
            td.classList.remove('hint-hidden');
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            _hintTimer = setTimeout(() => {
                const td2 = utils.$('target-display');
                if (td2) td2.classList.add('hint-hidden');
                _hintTimer = null;
            }, 2000);
        }

        function hideHintNow() {
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            const td = utils.$('target-display');
            if (td) td.classList.add('hint-hidden');
        }

        // ================================================================
        //  皮肤管理
        // ================================================================

        function applySkin(skin) {
            if (!skin) return;
            const gs = utils.$('game-screen');
            config.SKINS.forEach(s => gs.classList.remove('skin-' + s.id));
            gs.classList.add('skin-' + skin.id);
            state.set('currentSkin', skin.id);

            // 徽章
            utils.$('skin-badge')?.remove();
            const badge = document.createElement('div');
            badge.id = 'skin-badge';
            badge.style.cssText = 'position:fixed;bottom:20px;right:20px;background:rgba(0,0,0,0.7);color:white;padding:8px 16px;border-radius:20px;font-size:1rem;z-index:200;';
            badge.textContent = `🎨 ${skin.name}`;
            gs.appendChild(badge);

            events.emit('skin:change', skin);
        }

        // ================================================================
        //  主题入口
        // ================================================================

        /**
         * 从菜单点进主题
         * @param {object} topic 主题数据
         * @param {object|null} [level] 选中的关卡档位（同主题多档位时传入）
         * @param {boolean} [forceFighter] 是否以战斗机模式开始
         */
        exports.enterTopic = function (topic, level, forceFighter) {
            state.set('currentTopic', topic);
            _selectedLevelId = (level && level.levelId) ? level.levelId : null;
            state.applyScales();
            exports.startGame(!!forceFighter);
        };

        // ================================================================
        //  关卡档位切换（仅学拼音 / 学汉字 / 学单词：菜单单一入口，游戏内右下角切换）
        // ================================================================
        const LEVEL_SWITCH_TOPICS = new Set(['zh-pinyin', 'zh-chars', 'en-words']);
        let _levelSwitchEl = null;
        let _levelToastTimer = null;

        /** 保留主题全部档位：2 档用分段按钮，3 档以上用下拉框（受屏幕宽度限制更稳） */
        function levelOptionsFor(topic) {
            if (!topic) return [];
            const labels = ['入门', '进阶', '挑战', '高手', '大师'];
            const levels = (config.LEVELS || [])
                .filter(l => l.categoryId === topic.id)
                .sort((a, b) => (Number(a.difficulty) || 1) - (Number(b.difficulty) || 1));
            return levels.map((level, i) => {
                const idx = Math.max(0, Math.min(labels.length - 1, (Number(level.difficulty) || i + 1) - 1));
                return { label: labels[idx], level };
            });
        }

        function ensureLevelSwitch() {
            if (_levelSwitchEl && _levelSwitchEl.isConnected) return _levelSwitchEl;
            const wrap = document.createElement('div');
            wrap.id = 'level-switch';
            wrap.style.cssText = [
                'position:fixed',
                'right:calc(env(safe-area-inset-right, 0px) + 10px)',
                'bottom:calc(env(safe-area-inset-bottom, 0px) + 58px)',
                'z-index:170',
                'display:none',
                'align-items:center',
                'gap:4px',
                'padding:4px',
                'border-radius:999px',
                'background:rgba(255,255,255,.94)',
                'border:2px solid rgba(255,255,255,.9)',
                'box-shadow:0 4px 14px rgba(0,0,0,.2)'
            ].join(';');
            (utils.$('game-screen') || document.body).appendChild(wrap);
            _levelSwitchEl = wrap;
            return wrap;
        }

        function syncLevelSwitch() {
            const wrap = ensureLevelSwitch();
            const topic = state.get('currentTopic');
            if (!topic || !LEVEL_SWITCH_TOPICS.has(topic.id)) {
                wrap.style.display = 'none';
                return;
            }
            const options = levelOptionsFor(topic);
            if (options.length === 0) {
                wrap.style.display = 'none';
                return;
            }
            const current = state.get('currentLevelId');
            wrap.innerHTML = '';
            const switchTo = (opt) => {
                if (state.get('currentLevelId') === opt.level.levelId) return;
                // 按新档位重开本局，避免"打到一半题量对不上"
                exports.enterTopic(topic, opt.level, !!state.get('fighterMode'));
                showLevelToast(`已切换到${opt.label}，重新开始本关`);
            };
            if (options.length <= 2) {
                options.forEach(opt => {
                    const active = current === opt.level.levelId;
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.textContent = opt.label;
                    btn.dataset.levelId = opt.level.levelId;
                    btn.style.cssText = [
                        'border:0',
                        'border-radius:999px',
                        'padding:7px 14px',
                        'font-size:0.95rem',
                        'font-weight:700',
                        'line-height:1.1',
                        'cursor:pointer',
                        'white-space:nowrap',
                        active ? 'background:#FF7043' : 'background:transparent',
                        active ? 'color:#fff' : 'color:#5b5b5b'
                    ].join(';');
                    btn.addEventListener('click', () => switchTo(opt));
                    wrap.appendChild(btn);
                });
            } else {
                const sel = document.createElement('select');
                sel.id = 'level-switch-select';
                sel.setAttribute('aria-label', '选择关卡档位');
                sel.style.cssText = [
                    'border:0',
                    'border-radius:999px',
                    'background:transparent',
                    'padding:7px 10px',
                    'font-size:0.95rem',
                    'font-weight:700',
                    'color:#333',
                    'cursor:pointer',
                    'outline:none'
                ].join(';');
                options.forEach(opt => {
                    const o = document.createElement('option');
                    o.value = opt.level.levelId;
                    o.textContent = opt.label;
                    if (current === opt.level.levelId) o.selected = true;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', () => {
                    const opt = options.find(x => x.level.levelId === sel.value);
                    if (opt) switchTo(opt);
                });
                wrap.appendChild(sel);
            }
            wrap.style.display = 'flex';
        }

        function showLevelToast(text) {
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
                    'background:rgba(40,40,40,.86)',
                    'color:#fff',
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
        }

        // ================================================================
        //  拼句呈现方式切换（古诗 / 日常口语 / 成语 / 词语）
        //  点击 / 拖拽 / 动态 —— 与档位控件同一区域，按主题互斥显示
        // ================================================================
        const ORDER_STYLES = [
            { id: 'tap', name: '点击', label: '👆 点击' },
            { id: 'drag', name: '拖拽', label: '🧩 拖拽' },
            { id: 'dynamic', name: '动态', label: '🎬 动态' }
        ];
        let _orderSwitchEl = null;

        function isOrderTopic(topic) {
            const staticModes = App.get('staticModes');
            return !!(staticModes && typeof staticModes.isOrderedTopic === 'function'
                && staticModes.isOrderedTopic(topic));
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
            wrap.setAttribute('aria-label', '拼句呈现方式');
            wrap.style.cssText = [
                'position:fixed',
                'right:calc(env(safe-area-inset-right, 0px) + 10px)',
                'bottom:calc(env(safe-area-inset-bottom, 0px) + 58px)',
                'z-index:170',
                'display:none',
                'align-items:center',
                'gap:4px',
                'padding:4px',
                'border-radius:999px',
                'background:rgba(255,255,255,.94)',
                'border:2px solid rgba(255,255,255,.9)',
                'box-shadow:0 4px 14px rgba(0,0,0,.2)'
            ].join(';');
            (utils.$('game-screen') || document.body).appendChild(wrap);
            _orderSwitchEl = wrap;
            return wrap;
        }

        function syncOrderSwitch() {
            const wrap = ensureOrderSwitch();
            const topic = state.get('currentTopic');
            if (!isOrderTopic(topic)) {
                wrap.style.display = 'none';
                return;
            }
            const current = currentOrderStyle();
            wrap.innerHTML = '';
            ORDER_STYLES.forEach(opt => {
                const active = current === opt.id;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.textContent = opt.label;
                btn.dataset.orderStyle = opt.id;
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                btn.style.cssText = [
                    'border:0',
                    'border-radius:999px',
                    'padding:7px 10px',
                    'font-size:0.9rem',
                    'font-weight:700',
                    'line-height:1.1',
                    'cursor:pointer',
                    'white-space:nowrap',
                    active ? 'background:#FF7043' : 'background:transparent',
                    active ? 'color:#fff' : 'color:#5b5b5b'
                ].join(';');
                btn.addEventListener('click', () => {
                    if (currentOrderStyle() === opt.id) return;
                    try {
                        state.savePref('orderedStyle', opt.id);
                    } catch (err) {
                        console.error(err);
                        return;
                    }
                    // 换呈现方式按新内核重开本局，避免两套渲染同时存在
                    const levels = config.LEVELS || [];
                    const level = levels.find(l => l.levelId === state.get('currentLevelId'))
                        || levels.find(l => l.categoryId === topic.id) || null;
                    exports.enterTopic(topic, level, !!state.get('fighterMode'));
                    showLevelToast(`已切换为${opt.name}，重新开始本关`);
                });
                wrap.appendChild(btn);
            });
            wrap.style.display = 'flex';
        }

        // ================================================================
        //  游戏主流程
        // ================================================================

        /** 开始一局（可传 forceFighter 强制战斗机模式） */
        exports.startGame = function (forceFighter) {
            spawn.stopContinuousSpawn();
            // 上一局的飞行物（含暂停时被冻结的节点）必须一并清掉，否则重开/换档会留下
            // 不可回收但仍绑定点击的旧泡泡，可能参与新一局的判定。
            spawn.clearFlyingItems();
            // 静态玩法层在重开/换主题时必须先移除，避免上一批残留
            App.get('staticLayout')?.stop?.();
            audio.forceStop();
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            utils.$('target-display')?.classList.remove('hint-hidden');
            _currentTarget = null;
            _locked = false;
            _recentTargetTexts = [];
            newSession();
            ui.cancelSettingsPause?.();
            utils.$('game-screen')?.classList.remove('game-paused');
            utils.qsa('.missile').forEach(m => m.remove());

            // v2.0/P1：无当前 topic 时不能开局 — 回到语言菜单，避免 topic.items 崩溃
            const _topic0 = state.get('currentTopic');
            if (!_topic0 || !_topic0.items) {
                state.set('gameActive', false);
                state.set('paused', false);
                ui.showLanguageMenu(state.get('language') || 'en');
                return;
            }

            // 重置运行时状态
            state.resetForGame();

            state.set('gameActive', true);
            state.set('paused', false);
            state.set('correctOnce', 0);
            state.set('wrongAttempts', 0);
            _wrongClicks = 0;
            state.set('streak', 0);
            state.set('maxStreak', 0);
            state.set('targetPool', []);
            state.set('targetSpawnMiss', 0);
            state.set('skipCount', 0);

            const topic = state.get('currentTopic');

            // v2.7：按关卡配置决定本局目标数 / 过关线 / 音效包
            const levels = config.LEVELS || [];
            const level = (_selectedLevelId && levels.find(l => l.levelId === _selectedLevelId))
                       || levels.find(l => l.levelId === topic.levelId)
                       || levels.find(l => l.categoryId === topic.id)
                       || null;
            state.set('targetTotal', (level && level.targetTotal) || config.TARGET_TOTAL);
            state.set('passRate', (level && level.passRate) || config.PASS_RATE);
            state.set('currentLevelId', (level && level.levelId) || `${topic.id || 'level'}-lv1`);
            if (level && level.soundPackId) audio.setSoundPack(level.soundPackId);

            let items = [...topic.items];
            utils.shuffle(items);
            state.set('gameItems', items);
            state.set('targetPool', [...items]);

            // 隐藏临时 UI
            ['pause-screen', 'end-screen', 'settings-panel'].forEach(id => {
                utils.$(id)?.classList.add('hidden');
            });
            utils.$('order-panel')?.remove();
            utils.$('order-hint')?.remove();
            utils.$('phrase-slot-panel')?.remove();
            utils.$('game-screen')?.classList.remove('phrase-mode');
            if (fighter && typeof fighter.disable === 'function') {
                fighter.disable();
            }
            utils.$('skip-target-btn')?.classList.add('hidden');

            // 战斗机模式下先用 sky 皮肤
            if (forceFighter) {
                state.set('fighterMode', true);
                applySkin(config.SKINS.find(s => s.id === 'sky'));
                fighter.init();
            } else {
                state.set('fighterMode', false);
                applySkin(utils.randPick(config.SKINS));
            }

            ui.updateGameDisplay();
            ui.showScreen('game-screen');
            ui.updateCoinDisplay();
            exports.pickNewTarget();
            // 静态玩法不使用持续生成引擎：批次由 staticLayout 在 pickNewTarget 内重建
            const staticLayout = App.get('staticLayout');
            if (!(staticLayout && staticLayout.isActiveMode())) {
                spawn.startContinuousSpawn();
            }
            events.emit('game:start');
            syncLevelSwitch();
            syncOrderSwitch();
        };

        /** 选新目标 — 核心入口 */
        exports.pickNewTarget = function () {
            if (!state.get('gameActive') || state.get('paused')) return;

            // 达成目标数 → 结算（不再依赖词库是否用完）
            const total = state.get('targetTotal') || config.TARGET_TOTAL;
            if (state.get('correctOnce') >= total) {
                exports.endGame();
                return;
            }

            const topic = state.get('currentTopic');
            const items = (topic && topic.items) || [];
            if (items.length === 0) {
                exports.endGame();
                return;
            }

            // 题目级去重：最近 N 题不出现同一文本（按文本比较，避免同词重复条目对象不同而漏判）
            const uniqueTexts = new Set(items.map(i => i.text)).size;
            // 窗口按题库规模自适应：大题库最多记 5 题；小题库至少 1 题，唯一词 ≤1 时不设窗口
            const winSize = uniqueTexts <= 1 ? 0 : Math.min(5, Math.max(1, Math.floor(uniqueTexts / 3)));

            let pool = state.get('targetPool') || [];
            if (pool.length === 0) {
                pool = [...items];
                utils.shuffle(pool);
            }
            const prev = state.get('currentTarget');
            let pickIdx = winSize > 0
                ? pool.findIndex(it => !_recentTargetTexts.includes(it.text))
                : 0;
            if (pickIdx < 0) {
                // 窗口内已无新词：重置窗口而不是卡死（题库耗尽场景）
                _recentTargetTexts = [];
                pickIdx = 0;
            }
            // 兜底：绝不紧接着重复上一题
            if (prev && pool.length > 1 && pool[pickIdx].text === prev.text) {
                const alt = pool.findIndex(it => it.text !== prev.text);
                if (alt >= 0) pickIdx = alt;
            }
            const target = pool.splice(pickIdx, 1)[0];
            state.set('targetPool', pool);
            if (winSize > 0) {
                _recentTargetTexts.push(target.text);
                while (_recentTargetTexts.length > winSize) _recentTargetTexts.shift();
            }

            _currentTarget = target;
            _locked = false;
            state.set('currentTarget', target);

            // 根据 topic 自动 resolve 模式 + 初始化
            modes.initForTarget(target, topic);

            exports.updateTargetDisplay();
            utilsGame.updateBuildHints();
            // 先让「换一个」就位：静态布局要实测它的下沿来计算安全区
            exports.showSkipButton();
            // 静态玩法：新目标 → 重建整批（点选泡泡 / 排序槽位）
            const staticLayout = App.get('staticLayout');
            if (staticLayout && staticLayout.isActiveMode()) {
                // 静态玩法不使用战斗机输入通道，避免两套点击/命中同时生效
                if (state.get('fighterMode')) {
                    state.set('fighterMode', false);
                    if (fighter && typeof fighter.disable === 'function') fighter.disable();
                }
                staticLayout.renderBatch();
            } else {
                // 动态拼句：换题后只请求补发，正确 token 会在随机延迟后随一批泡泡出现
                if (state.get('currentMode') === 'build') {
                    spawn.requestRefill?.();
                }
            }
            showHintTemporarily();
            ui.updateGameDisplay();

            // 声音优先：拼一拼/静态排序读整句；找一找 / 配一配 / 静态点选读目标
            if (state.get('currentMode') === 'build' || state.get('currentMode') === 'static-order') {
                audio.speakIdiom(modes.displayTextFor(target), state.get('language') === 'en' ? 'en-US' : 'zh-CN');
            } else {
                exports.runWhenActive(() => exports.replayTarget(), 250);
            }

            events.emit('target:change', _currentTarget);
        };

        /** 跳过当前目标（不计分、不扣分） */
        exports.skipCurrentTarget = function () {
            if (!state.get('gameActive') || state.get('paused') || _locked) return;
            state.set('skipCount', (state.get('skipCount') || 0) + 1);
            state.set('targetSpawnMiss', 0);
            state.set('phraseNextIdx', 0);
            _locked = true;
            // 被跳过的目标放回题库末尾，不消耗"要答对 N 题"的进度
            const pool = state.get('targetPool') || [];
            if (_currentTarget) { pool.push(_currentTarget); state.set('targetPool', pool); }
            _currentTarget = null;
            state.set('currentTarget', null);
            // 动态玩法：跳过也属于换题，不清屏；旧泡泡继续按寿命飞走
            App.get('staticLayout')?.clear?.();
            audio.forceStop();
            exports.runWhenActive(exports.pickNewTarget, 350);
        };

        /** 退出游戏 — 完整 teardown：会话失效、定时器清空、临时节点与朗读全部清理 */
        exports.exitGame = function () {
            state.set('gameActive', false);
            state.set('paused', false);
            state.set('fighterMode', false);
            if (_levelSwitchEl) _levelSwitchEl.style.display = 'none';
            if (_orderSwitchEl) _orderSwitchEl.style.display = 'none';
            utils.$('level-switch-toast')?.remove();
            newSession();
            spawn.stopContinuousSpawn();
            audio.forceStop();
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            utils.$('target-display')?.classList.remove('hint-hidden');
            spawn.clearFlyingItems();
            App.get('staticLayout')?.stop?.();
            utils.qsa('.missile, .fx-temp').forEach(n => n.remove());
            utils.$('game-screen')?.classList.remove('game-paused');
            if (fighter && typeof fighter.disable === 'function') {
                fighter.disable();
            }
            _currentTarget = null;
            _locked = true;
            config.SKINS.forEach(s => utils.$('game-screen')?.classList.remove('skin-' + s.id));
            utils.$('skin-badge')?.remove();
            utils.$('phrase-slot-panel')?.remove();
            utils.$('game-screen')?.classList.remove('phrase-mode');
            utils.$('skip-target-btn')?.classList.add('hidden');

            // 金币落盘
            state.saveCoins();

            // 清理临时界面（暂停/结算/设置面板）再切回菜单，避免残留遮罩
            ['pause-screen', 'end-screen', 'settings-panel'].forEach(id => {
                utils.$(id)?.classList.add('hidden');
            });

            if (state.get('language')) ui.showLanguageMenu(state.get('language'));
            else ui.goHome();
        };

        /** 按集中配置的阈值换算星级（0~3） */
        function calcStars(percent) {
            const rules = config.STAR_RULES || [];
            for (let i = 0; i < rules.length; i++) {
                if (percent >= rules[i].minPercent) return rules[i].stars;
            }
            return 0;
        }

        /** 结算页星级节点（只创建一次，不依赖 index.html 改版） */
        function ensureEndStars() {
            let el = utils.$('end-stars');
            if (!el) {
                el = document.createElement('div');
                el.id = 'end-stars';
                el.style.cssText = 'font-size:2rem;letter-spacing:.18em;color:#FFC107;text-align:center;margin:2px 0 8px;';
                const title = utils.$('end-title');
                if (title && title.parentNode) title.parentNode.insertBefore(el, title.nextSibling);
                else utils.$('end-screen')?.appendChild(el);
            }
            return el;
        }

        /** 结束游戏 */
        exports.endGame = function () {
            state.set('gameActive', false);
            state.set('fighterMode', false);
            newSession();
            spawn.stopContinuousSpawn();
            audio.forceStop();
            if (_hintTimer) { clearTimeout(_hintTimer); _hintTimer = null; }
            spawn.clearFlyingItems();
            App.get('staticLayout')?.stop?.();
            utils.qsa('.missile, .fx-temp').forEach(n => n.remove());
            utils.$('game-screen')?.classList.remove('game-paused');
            if (fighter && typeof fighter.disable === 'function') {
                fighter.disable();
            }
            _currentTarget = null;
            _locked = true;

            const done = state.get('correctOnce');
            const total = state.get('targetTotal') || config.TARGET_TOTAL;
            // 准确率只统计主动点错；漏点按既有设计不惩罚，也不进入分母
            const wrongClicks = _wrongClicks;
            const attempts = done + wrongClicks;
            const accuracy = attempts > 0 ? done / attempts : 1;
            const percent = Math.round(accuracy * 100);
            const pass = accuracy >= (state.get('passRate') || config.PASS_RATE);
            const stars = calcStars(percent);
            utils.$('skip-target-btn')?.classList.add('hidden');
            state.set('paused', false);
            utils.$('pause-screen')?.classList.add('hidden');
            utils.$('settings-panel')?.classList.add('hidden');

            // v2.6：过关/结算音效（levelUp）
            if (pass) audio.playSound('classic', 'levelUp');

            // v2.0/P1：记录关卡进度
            try {
                const progress = App.get('progress');
                const topic = state.get('currentTopic') || {};
                const levelId = state.get('currentLevelId') || topic.levelId || `${topic.id || 'level'}-lv1`;
                progress.recordResult(levelId, { percent, pass, correctOnce: done, total, bestScore: percent });
            } catch (e) {}

            let title;
            if (stars === 3) title = `🎉 出色通关！答对 ${done} / ${total}，点错 ${wrongClicks} 次`;
            else if (pass) title = `✨ 通过！准确率 ${percent}%（点错 ${wrongClicks} 次）`;
            else title = `💪 继续加油！准确率 ${percent}%（点错 ${wrongClicks} 次）`;

            utils.$('end-title').textContent = title;
            const starEl = ensureEndStars();
            starEl.textContent = stars > 0
                ? '★'.repeat(stars) + '☆'.repeat(3 - stars)
                : '☆☆☆';
            utils.$('end-score').textContent = percent + ' / 100';
            utils.$('end-coins').textContent = state.get('coins');
            utils.$('end-streak').textContent = state.get('maxStreak');
            utils.$('end-screen').classList.remove('hidden');

            events.emit('game:end', { percent, pass, done, total, stars, accuracy, wrongClicks });
        };

        // ================================================================
        //  点击处理分发 — 纯分发，不含业务逻辑
        // ================================================================

        /** 点击命中后让该飞行物淡出并移除（防止重复点击/残留） */
        function fadeOutFlying(el) {
            el.classList.add('already-clicked');
            el.style.animationPlayState = 'paused';
            el.onclick = null;
            el.style.transition = 'all 0.3s';
            el.style.opacity = '0';
            el.style.transform = 'scale(0.5)';
            setTimeout(() => {
                const els = state.all().flyingElements;
                const idx = els.indexOf(el);
                if (idx >= 0) els.splice(idx, 1);
                el.remove();
            }, 400);
        }
        // 供其它模块（拆字/反义词）统一清除飞行物
        exports.fadeOutFlying = fadeOutFlying;

        /**
         * 记录一次“主动点错”，与 dynamic 点错泡泡使用同一口径。
         * 静态排序（点击/拖拽）不经过 handleFlyingClick，需显式上报。
         */
        exports.noteWrongClick = function () {
            _wrongClicks += 1;
        };

        /**
         * 命中反馈：先放大定格（独立 scale 属性，与飞行 transform 动画叠加），
         * 保持约 240ms 后再淡出移除。仅用于 find / static-find（含静态点选）。
         * 全程非阻塞：总时长 ~680ms，短于 850ms 的换题计时。
         */
        function popOutFlying(el) {
            if (!el) return;
            el.classList.add('already-clicked', 'hit-popping');
            el.style.animationPlayState = 'paused';   // 定格飞行位置
            el.onclick = null;
            _poppedEls.add(el);

            // 静态点选会在命中瞬间清空整个 static-layer：先把命中的泡泡摘到 stage，
            // 让它继续完成放大→淡出（坐标本就相对铺满舞台的 static-layer，摘出后位置不变）
            if (el.classList.contains('static-bubble')) {
                const parent = el.parentNode;
                const stage = utils.$('stage');
                if (parent && parent.id === 'static-layer' && stage) {
                    el.style.zIndex = '260';
                    stage.appendChild(el);
                }
            }

            const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            const popMs = reduce ? 0 : 180;
            const holdMs = reduce ? 60 : 240;
            const fadeMs = reduce ? 140 : 220;
            const peak = reduce ? 1.08 : 1.35;
            const anims = [];

            if (typeof el.animate === 'function') {
                try {
                    const pop = el.animate(
                        [{ scale: '1' }, { scale: String(peak) }],
                        { duration: Math.max(1, popMs), easing: 'cubic-bezier(.2, 1.5, .4, 1)', fill: 'forwards' }
                    );
                    anims.push(pop);
                    _hitAnims.add(pop);
                } catch (err) {
                    el.style.scale = String(peak);
                }
            } else {
                // 旧浏览器无 WAAPI：退化为独立 scale 属性定格（仍不与 transform 动画冲突）
                el.style.scale = String(peak);
            }

            const startFade = () => {
                if (!el.isConnected) return;
                if (typeof el.animate === 'function') {
                    try {
                        const a = el.animate([{ opacity: 1 }, { opacity: 0 }], {
                            duration: fadeMs, easing: 'ease-out', fill: 'forwards'
                        });
                        anims.push(a);
                        _hitAnims.add(a);
                    } catch (err) { el.style.opacity = '0'; }
                } else {
                    el.style.transition = 'opacity ' + fadeMs + 'ms ease-out';
                    el.style.opacity = '0';
                }
            };

            exports.runWhenActive(() => {
                startFade();
                exports.runWhenActive(() => {
                    anims.forEach(a => {
                        _hitAnims.delete(a);
                        try { a.cancel(); } catch (e) {}
                    });
                    _poppedEls.delete(el);
                    const list = state.all().flyingElements;
                    const idx = list.indexOf(el);
                    if (idx >= 0) list.splice(idx, 1);
                    el.remove();
                }, fadeMs + 40);
            }, popMs + holdMs);
        }
        exports.popOutFlying = popOutFlying;
        /** 飞行物点击入口 — 分发到 modes 判断 */
        exports.handleFlyingClick = function (element, item, displayText) {
            if (state.get('paused') || !state.get('gameActive')) return;
            if (element.classList.contains('already-clicked')) return;
            if (_locked) return;
            // 双重检查：优先用闭包变量， fallback 到 state
            if (!_currentTarget && !state.get('currentTarget')) return;

            const result = modes.handleClick(element, item, displayText);
            switch (result) {
                case 'correct':
                case 'match-correct': {
                    _locked = true;
                    utilsGame.awardCorrect(state.get('streak'));
                    effects.celebrateHit(element);   // 随机命中特效
                    audio.playSound('success');
                    // 动态玩法：只收走被点中的这个（先放大定格再淡出），
                    // 其余泡泡继续按自己的飞行寿命流动，不清屏、不清同答案副本。
                    popOutFlying(element);
                    // 静态点选仍按整批清屏（静态玩法不在本次动态流水改造范围）
                    const staticLayout = App.get('staticLayout');
                    if (staticLayout && staticLayout.isActiveMode()) staticLayout.clear();
                    exports.runWhenActive(exports.pickNewTarget, 850);
                    break;
                }
                case 'wrong':
                case 'match-wrong': {
                    _wrongClicks += 1;   // 主动点错计入准确率；漏点不计
                    utilsGame.awardWrong();
                    state.set('targetSpawnMiss', 1);   // 下一轮优先刷出正确答案
                    effects.showFail(element);       // 只抖动（失败特效 + 屏幕抖动），不移除泡泡
                    audio.playSound('fail');
                    exports.runWhenActive(exports.replayTarget, 550);
                    break;
                }
                case 'build-correct':
                    utilsGame.handleBuildCorrect(element);
                    break;
                case 'build-wrong':
                    _wrongClicks += 1;   // 拼合时点错同样计入准确率
                    utilsGame.handleBuildWrong(element);
                    break;
                case 'static-wrong':
                    // 静态点选：保留整批，不再淡出/清屏，失败反馈交给静态布局层
                    _wrongClicks += 1;
                    App.get('staticLayout')?.showWrong?.(element);
                    break;
            }
            return result;
        };

        /** 飞行物飞过去没被点 — 交给 modes */
        exports.handleFlyingMissed = function (el, item) {
            if (!state.get('gameActive') || _locked) return;
            modes.handleMissed(el, item);
        };

        // ================================================================
        //  UI 辅助
        // ================================================================

        /** 更新目标大字 / 模式提示 */
        exports.updateTargetDisplay = function () {
            const render = App.get('render');
            const item = state.get('currentTarget');
            const targetEl = utils.$('target-text');
            const labelEl = utils.$('target-label');
            const mode = state.get('currentMode');
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';

            // 顶部模式说明（始终跟随模式）
            const matchRel = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            // 静态拼句的两种呈现文案：点选用「点一点」，拖拽用「拖一拖」
            const staticModes = App.get('staticModes');
            const tapStyle = !!(staticModes && typeof staticModes.isTapStyle === 'function' && staticModes.isTapStyle());
            if (labelEl) {
                labelEl.textContent = mode === 'match'
                    ? (matchRel === 'synonym' ? '✨ 找同义词（意思相同）：' : '↔️ 找反义词（意思相反）：')
                    : ({
                        find: '🔍 听一听，找到：',
                        build: '🧩 听一听，拼一拼：',
                        'static-find': '🫧 静态点选 · 找到：',
                        'static-order': tapStyle ? '👆 点一点，拼一拼：' : '🧩 拖一拖，排一排：'
                    }[mode] || '🔍 听一听，找到：');
            }
            const modeHint = utils.$('mode-hint');
            if (modeHint) {
                modeHint.textContent = mode === 'match'
                    ? (matchRel === 'synonym' ? '✨ 同义词 · 点出意思相同的字' : '↔️ 反义词 · 点出意思相反的字')
                    : ({
                        find: '🔍 找一找 · 点出听到的',
                        build: '🧩 拼一拼 · 按顺序点出',
                        'static-find': '🫧 静态点选 · 点出听到的',
                        'static-order': tapStyle ? '👆 依次点泡泡 · 按顺序拼句' : '🧩 拖拽排序 · 按顺序拖进方框'
                    }[mode] || '🔍 找一找');
            }

            if (!item || !targetEl) return;

            if (mode === 'match') {
                const prompt = state.get('pairPromptChar');
                const pinyin = state.get('pairPromptPinyin');
                targetEl.innerHTML = pinyin ? render.makeRuby(prompt, pinyin) : prompt;
                targetEl.dataset.plainText = prompt;
                // 声音优先：同时说明找反义词还是同义词（与题目同形态）
                const relationText = modes.displayTextFor({ text: matchRel === 'synonym' ? '同义词：' : '反义词：' });
                targetEl.dataset.speakText = relationText + prompt;
                return;
            }

            // 拼一拼 / 静态排序：纯语音出题，顶部不显示答案（槽位面板负责展示）
            if (mode === 'build' || mode === 'static-order') {
                targetEl.innerHTML = '';
                targetEl.dataset.plainText = '';
                targetEl.dataset.speakText = modes.displayTextFor(item);
                return;
            }

            // 显示形态统一由 modes.displayTextFor 决定：字母随机、单词全小写、中文按繁体
            let targetText = modes.displayTextFor(item);

            if (item.pinyin) {
                targetEl.innerHTML = render.makeRuby(targetText, item.pinyin);
            } else {
                targetEl.textContent = targetText;
            }
            targetEl.dataset.plainText = targetText;
            // 学拼音：item.text 是拉丁字母（b / zh / ü…），直接朗读会被念成英文字母，
            // 因此改用其注音汉字（item.word，如 b→播）作为朗读文本；拼音字母仅作视觉提示。
            // 英文显示随机大小写，但朗读要用原词（避免 TTS 把全大写逐字母念）。
            const zhSpeakText = (item.word && /^[A-Za-züÜ]+$/.test(item.text)) ? item.word : targetText;
            targetEl.dataset.speakText = (state.get('language') === 'en') ? item.text : zhSpeakText;
        };

        /** 更新拼一拼槽位面板（委托 utilsGame，统一实现） */
        exports.updatePhraseHints = function () {
            utilsGame.updateBuildHints();
        };

        /** 换一个按钮 */
        exports.showSkipButton = function () {
            let btn = utils.$('skip-target-btn');
            if (!btn) {
                btn = document.createElement('button');
                btn.id = 'skip-target-btn';
                btn.textContent = '🔄 换一个';
                btn.style.cssText = 'position:absolute;top:70px;right:16px;z-index:150;padding:12px 22px;border-radius:28px;border:3px solid #fff;background:#FF9800;color:white;font-size:clamp(1.05rem,4vw,1.4rem);font-weight:bold;cursor:pointer;box-shadow:0 6px 18px rgba(255,152,0,0.5);';
                btn.addEventListener('click', exports.skipCurrentTarget);
                utils.$('game-screen').appendChild(btn);
            }
            btn.classList.remove('hidden');
        };

        // ================================================================
        //  暂停 / 发音 / 清理
        // ================================================================

        /**
         * 暂停：冻结动画/生成/语音，保留场上对象与题面；幂等
         * @param {{showOverlay?: boolean}} [options] showOverlay=false 用于设置面板触发的暂停，
         *        由设置面板自身作为可见遮罩，避免两层浮层叠加。
         */
        function pauseGame(options) {
            if (!state.get('gameActive') || state.get('paused')) return false;
            const showOverlay = !options || options.showOverlay !== false;
            state.set('paused', true);
            const pauseScreen = utils.$('pause-screen');
            const gs = utils.$('game-screen');
            utils.qsa('.flying-item').forEach(el => { el.style.animationPlayState = 'paused'; });
            _hitAnims.forEach(a => { try { a.pause(); } catch (e) {} });   // 命中放大/淡出同步冻结
            gs?.classList.add('game-paused');   // 同时冻结特效/装饰的 CSS 动画
            utils.qsa('.missile').forEach(m => m.remove());   // 导弹是瞬时节点，暂停时清掉避免恢复后跳帧
            audio.forceStop();
            utils.$('settings-panel')?.classList.add('hidden');
            if (showOverlay) pauseScreen?.classList.remove('hidden');
            // 暂停时直接使用暂停界面的内联设置（不再打开通用 settings-panel，避免两层浮层冲突）
            spawn.stopContinuousSpawn();
            ui.openGameSettings();
            events.emit('game:pause');
            return true;
        }

        /** 恢复：沿用暂停前的场上对象，不补铺、不重播，积压任务统一放行；幂等 */
        function resumeGame() {
            if (!state.get('gameActive') || !state.get('paused')) return false;
            state.set('paused', false);
            utils.qsa('.flying-item').forEach(el => {
                // 正在播放命中反馈的元素保持定格，避免恢复后继续飘走
                if (!el.classList.contains('hit-popping')) el.style.animationPlayState = 'running';
            });
            _hitAnims.forEach(a => { try { a.play(); } catch (e) {} });   // 恢复命中放大/淡出
            utils.$('game-screen')?.classList.remove('game-paused');
            utils.$('pause-screen')?.classList.add('hidden');
            utils.$('settings-panel')?.classList.add('hidden');
            // 静态玩法没有生成循环；恢复时不要启动动态流水线
            const staticLayout = App.get('staticLayout');
            if (!(staticLayout && staticLayout.isActiveMode())) {
                spawn.startContinuousSpawn({ resupply: false });
            }
            flushDeferredTasks();
            events.emit('game:resume');
            return true;
        }

        exports.togglePause = function () {
            if (!state.get('gameActive')) return;
            if (state.get('paused')) resumeGame(); else pauseGame();
        };

        /** 供设置面板复用：进入设置即暂停（不叠加暂停遮罩） / 关闭设置恢复 */
        exports.pauseForSettings = function () {
            return pauseGame({ showOverlay: false });
        };
        exports.resumeFromSettings = resumeGame;
        exports.isPaused = function () { return !!state.get('paused'); };

        exports.replayTarget = function () {
            if (!state.get('gameActive') || state.get('paused')) return;
            showHintTemporarily();
            const el = utils.$('target-text');
            const text = (el && (el.dataset.speakText || el.dataset.plainText || el.textContent)) || '';
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
            // 拼一拼 / 静态排序：重听整条成语、诗句或句子（用与显示一致的形态）
            if (state.get('currentMode') === 'build' || state.get('currentMode') === 'static-order') {
                if (text) audio.speakIdiom(text, lang);
                return;
            }
            if (text) audio.speakTwice(text, lang);
        };

        // ================================================================
        //  初始化
        // ================================================================

        exports.init = function () {
            // 键盘快捷键
            document.addEventListener('keydown', e => {
                // 设置面板打开时不响应快捷键，避免绕过面板状态
                const settingsOpen = !utils.$('settings-panel')?.classList.contains('hidden');
                if (settingsOpen) return;
                if (e.code === 'Space' && state.get('gameActive')) { e.preventDefault(); exports.togglePause(); }
                if (e.code === 'KeyR' && state.get('gameActive') && !state.get('paused')) exports.replayTarget();
            });

            // ---- 游戏界面 ----
            bind('btn-toggle-pause', exports.togglePause);
            // 顶部「返回」= 直接回菜单；暂停/设置只由右上角 ⏸️ 触发，避免两个热区语义混淆
            bind('btn-exit-game', function () {
                exports.exitGame();
            });
            bind('replay-btn', exports.replayTarget);

            // ---- 临近减速：光标/触点接线（只传给 spawn，不参与判定）----
            const stage = utils.$('stage');
            if (stage) {
                stage.addEventListener('mousemove', e => spawn.updatePointer(e.clientX, e.clientY, false), { passive: true });
                stage.addEventListener('mouseleave', () => spawn.clearPointer());
                stage.addEventListener('touchstart', e => {
                    const t = e.touches[0];
                    if (t) spawn.updatePointer(t.clientX, t.clientY, true);
                }, { passive: true });
                stage.addEventListener('touchmove', e => {
                    const t = e.touches[0];
                    if (t) spawn.updatePointer(t.clientX, t.clientY, true);
                }, { passive: true });
                stage.addEventListener('touchend', () => spawn.clearPointer(), { passive: true });
                stage.addEventListener('touchcancel', () => spawn.clearPointer(), { passive: true });
            }

            // ---- 切后台自动暂停，回到前台由孩子点「继续」----
            document.addEventListener('visibilitychange', () => {
                if (document.hidden && state.get('gameActive') && !state.get('paused')) pauseGame();
            });

            // ---- 设置面板（settings-panel）----
            bind('voice-test-btn', () => {
                const text = state.get('language') === 'en'
                    ? "Hello kids! Let's learn together!"
                    : '小朋友，你好！今天学习真开心！';
                const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
                audio.speakTwice(text, lang);
            });
            bind('btn-start-from-settings', () => {
                utils.$('settings-panel')?.classList.add('hidden');
                state.applyScales();
                exports.startGame();
            });

            // ---- 暂停界面（pause-screen）----
            bind('btn-resume-game', exports.togglePause);
            bind('btn-start-in-pause', () => {
                utils.$('pause-screen')?.classList.add('hidden');
                exports.startGame();
            });
            bind('btn-exit-game-2', exports.exitGame);
            bindPauseSliders();

            // ---- 结束界面（end-screen）----
            bind('btn-play-again', () => exports.startGame());
            bind('btn-back-menu', () => {
                utils.$('end-screen')?.classList.add('hidden');
                ui.showLanguageMenu(state.get('language'));
            });

            // 事件订阅：设置变化 → 速度立即作用到在飞对象；暂停面板文案实时同步
            events.on('setting:change', (payload) => {
                if (!state.get('gameActive')) return;
                if (payload && payload.key === 'speedLevel') spawn.applySpeedToFlying();
                if (state.get('paused')) ui.openGameSettings();
            });

            // 全局兼容：暴露原函数名
            window.startGame = exports.startGame;
            window.exitGame = exports.exitGame;
            window.togglePause = exports.togglePause;
            window.replayTarget = exports.replayTarget;
            window.showLanguageMenu = ui.showLanguageMenu;
            window.goHome = ui.goHome;
            window.applyScales = state.applyScales;
            window.randPick = utils.randPick;
            window.shuffle = utils.shuffle;
        };

        /** 简化的 id → click 绑定 */
        function bind(id, fn) {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', fn);
        }

        /** 暂停界面的 slider 绑定 — 取值/档位文案/持久化键全部复用 state 的统一实现 */
        function bindPauseSliders() {
            const pairs = [
                ['pause-count-slider', 'itemCount', 'pause-count-value'],
                ['pause-speed-slider', 'speedLevel', 'pause-speed-value'],
                ['pause-font-slider', 'fontScaleValue', 'pause-font-value'],
                ['pause-emoji-slider', 'emojiScaleValue', 'pause-emoji-value']
            ];
            pairs.forEach(([id, key, labelId]) => {
                const slider = document.getElementById(id);
                if (!slider) return;
                slider.addEventListener('input', e => {
                    const v = parseInt(e.target.value, 10);
                    try {
                        state.savePref(key, v);
                    } catch (err) {
                        console.error(err);
                        return;
                    }
                    state.applyScales();
                    const labelEl = utils.$(labelId);
                    if (labelEl) labelEl.textContent = state.getSettingLabel(key, v);
                });
            });
            ui.openGameSettings();
        }

    });
})();