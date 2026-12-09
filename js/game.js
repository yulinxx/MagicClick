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
        const levelService = App.get('levels');
        const hints = App.get('hints');
        const rushTimer = App.get('rushTimer');
        const teardown = App.get('teardown');

        /** Runner resolution lives in modes (mode/runner registry). */
        function isStaticRunner() {
            return modes.resolveRunner(null, null).id === 'static';
        }

        let _currentTarget = null;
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

        /** 当前级数（用于提示词策略）；随机视为高级 */
        function currentLevelNumber() {
            return hints.currentLevelNumber(state.get('currentTopic') || {}, state.get('currentLevelId') || '');
        }
        exports.currentLevelNumber = currentLevelNumber;

        // 限时冲刺每题倒计时已独立到 js/rush-timer.js；这里只调用共享模块。

        // 提示显隐与定时已独立到 js/hints.js；这里保留门面转发。
        exports.showHint = function () { hints.showHint(); };
        exports.hideHint = function () { hints.hideHint(); };

        // ================================================================
        //  皮肤管理
        // ================================================================

        /** 每局目标数统一兜底：最低不少于 config.MIN_TARGET_TOTAL，避免旧存档/手写关卡低于下限 */
        function minTargetTotal() {
            return Number(config.MIN_TARGET_TOTAL) || Number(config.TARGET_TOTAL) || 20;
        }

        function resolveTargetTotal(level) {
            const min = minTargetTotal();
            const raw = (level && level.targetTotal != null) ? level.targetTotal : config.TARGET_TOTAL;
            return Math.max(min, Number(raw) || min);
        }

        function currentTargetTotal() {
            const min = minTargetTotal();
            const raw = state.get('targetTotal') || config.TARGET_TOTAL;
            return Math.max(min, Number(raw) || min);
        }

        function applySkin(skin) {
            if (!skin) return;
            const gs = utils.$('game-screen');
            config.SKINS.forEach(s => gs.classList.remove('skin-' + s.id));
            gs.classList.add('skin-' + skin.id);
            state.set('currentSkin', skin.id);

            // 不显示右下角皮肤徽章，避免遮挡太多元素 / 干扰
            utils.$('skin-badge')?.remove();

            // Scene decor is declared by the skin package (decor/spawnPolicy).
            spawn.applySkinDecor(skin);

            events.emit('skin:change', skin);
        }

        /** 设置面板即时换皮肤：传空 / random 表示重新随机一款 */
        exports.applySkinById = function (id) {
            const access = App.get('access');
            const skins = (config.SKINS || []).filter(s => !access || access.canUse(s));
            const skin = id ? skins.find(s => s.id === id) : null;
            applySkin(skin || (skins.length ? utils.randPick(skins) : null));
        };

        // ================================================================
        //  主题入口
        // ================================================================

        /** canonical id -> manifest key */
        /** langFromId/keyFromId 已统一到 utils，避免与 levels 各维护一份。 */

        /**
         * 从菜单点进主题（异步：先加载该级词库，再开局）
         * @param {object} topic 主题数据
         * @param {object|null} [level] 选中的关卡档位；{ random:true } 表示随机级
         * @param {boolean} [_legacyFighter] 已废弃：飞机现为随机皮肤，不再强制战斗机玩法
         */
        exports.enterTopic = async function (topic, level, _legacyFighter) {
            const isMath = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
            const lang = topic.lang || utils.langFromId(topic.id) || state.get('language') || 'zh';
            const key = topic.key || utils.keyFromId(topic.id, lang);
            const id = topic.id || `${lang}-${key}`;
            // 学近反义词：一个入口，按 pairRelation 切换两套题库；级数仍沿用 zh-antonyms。
            const isPairRelationTopic = !isMath && lang === 'zh' && (id === 'zh-antonyms' || key === 'antonyms');
            const pairRelation = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            const sourceKey = isPairRelationTopic
                ? (pairRelation === 'synonym' ? 'synonyms' : 'antonyms')
                : key;
            // 数学题只是借用「学数字」的级数范围，元信息仍从 zh/numbers 读取
            const metaLang = isMath ? 'zh' : lang;
            const metaKey = isMath ? (topic.key || 'numbers') : sourceKey;
            const DL = window.DataLoader;

            // 解析级数：Random 跨级；否则用 level.manifestLevel / difficulty / level
            let levelNum = 1;
            let random = !!(level && level.random);
            let totalLevels = (level && level.totalLevels) || 1;
            try {
                const meta = DL && typeof DL.getTopicMeta === 'function' ? DL.getTopicMeta(metaLang, metaKey) : null;
                if (meta && meta.totalLevels) totalLevels = meta.totalLevels;
            } catch (e) {}
            // 数学沿用「学数字」全部 5 级（P2 起开放乘除 / 负数小数 / 分数）；
            // 乘法闯关单列「初/中/高」3 级（随机档由 levels.optionsFor 追加）。
            if (isMath) {
                if (topic.mulTableMode) {
                    totalLevels = (Array.isArray(topic.mathLevels) && topic.mathLevels.length)
                        ? topic.mathLevels.length : 3;
                } else {
                    totalLevels = (topic.reviewMode || topic.dailyMode) ? 1 : Math.min(5, totalLevels || 5);
                }
            }
            if (random) {
                levelNum = 0; // 标记随机
            } else if (level) {
                levelNum = Number(level.manifestLevel || level.difficulty || level.level || 1) || 1;
                if (isMath) levelNum = Math.max(1, Math.min(totalLevels, levelNum));
            }

            // 加载/生成题目：数学走生成器，其他主题走词库
            let items = Array.isArray(topic.items) ? topic.items : [];
            if (isMath) {
                const gen = App.get('mathGen');
                const prog = App.get('progress');
                if (gen && topic.mulTableMode && typeof gen.buildMulTablePool === 'function') {
                    // 九九乘法表：初/中/高按因数范围出题，随机档(levelNum=0)用全表；
                    // 每局重新洗牌，多备几题作缓冲。只有初级题目会语音报答案。
                    items = gen.buildMulTablePool(24, random ? 0 : levelNum);
                } else if (gen && topic.dailyMode && typeof gen.buildPool === 'function') {
                    const date = App.get('math')?.todayKey?.() || '';
                    let daily = prog?.getMathDaily?.(date);
                    if (!daily || !Array.isArray(daily.questions) || !daily.questions.length) {
                        const qs = gen.buildPool(0, 5, 15);
                        prog?.saveMathDaily?.(date, qs);
                        daily = { questions: qs };
                    }
                    items = daily.questions.map(q => Object.assign({}, q));
                } else if (gen && topic.reviewMode && typeof gen.buildReviewPool === 'function') {
                    items = gen.buildReviewPool(prog?.getMathReview?.() || [], 24);
                } else if (gen && typeof gen.buildPool === 'function') {
                    items = gen.buildPool(random ? 0 : levelNum, totalLevels, 24);
                } else {
                    items = [];
                }
            } else {
                // 调用方显式传入自定义 items 且未指定级别时，尊重调用方（如测试/子集/自定义词包）
                const hasCustomItems = Array.isArray(topic.items) && topic.items.length > 0;
                const shouldLoad = !hasCustomItems || !!level || random || !!topic.forceLoad;
                if (shouldLoad && DL && typeof DL.loadLevel === 'function') {
                    try {
                        if (random && typeof DL.loadRange === 'function') {
                            items = await DL.loadRange(lang, sourceKey, 1, totalLevels);
                        } else {
                            const loaded = await DL.loadLevel(lang, sourceKey, levelNum || 1);
                            if (loaded && Array.isArray(loaded.items) && loaded.items.length) items = loaded.items;
                        }
                    } catch (e) { console.warn('[game] 词库加载失败，回退种子', e); }
                }
                if (!items || !items.length) items = Array.isArray(topic.items) ? topic.items : [];
            }

            // 主题级玩法（poems 古诗、pair 反义词等）来自分片元信息
            let playMode = topic.playMode;
            let mode = topic.mode;
            let pairMode = topic.pairMode;
            if (!isMath) {
                try {
                    const meta = DL && DL.getTopicMeta ? DL.getTopicMeta(lang, sourceKey) : null;
                    if (meta) {
                        if (!playMode && meta.playMode) playMode = meta.playMode;
                        if (!mode && meta.mode) mode = meta.mode;
                        if (!pairMode && meta.pairMode) pairMode = meta.pairMode;
                    }
                } catch (e) {}
            }
            if (isPairRelationTopic) {
                mode = pairRelation;
                pairMode = pairRelation;
            }

            const nextTopic = Object.assign({}, topic, {
                id, key, lang: isMath ? 'math' : lang, items,
                level: levelNum, manifestLevel: levelNum, totalLevels, random,
                ...(isMath ? { generator: 'math', type: 'math', playType: 'math' } : {}),
                ...(playMode ? { playMode } : {}),
                ...(mode ? { mode } : {}),
                ...(pairMode ? { pairMode } : {})
            });

            state.set('currentTopic', nextTopic);
            state.set('language', nextTopic.lang);
            _selectedLevelId = random ? `${id}-lv0-random` : ((level && level.levelId) || `${id}-lv${levelNum}`);
            state.applyScales();
            exports.startGame();
        };

        // ================================================================
        //  关卡档位切换：所有多级主题共用「选择级数」；游戏内动态/静态 + 级数固定底栏。
        // ================================================================
        let _levelSwitchEl = null;
        let _levelToastTimer = null;

        // 级数档位的推导已集中到 js/levels.js：game 只负责渲染糖葫芦选择器。

        /** 级数 / 玩法两个开关共用一行浮条，避免各自 fixed 互相遮挡 */
        let _switchBarEl = null;
        function ensureSwitchBar() {
            if (_switchBarEl && _switchBarEl.isConnected) return _switchBarEl;
            const bar = document.createElement('div');
            bar.id = 'game-switches';
            (utils.$('game-screen') || document.body).appendChild(bar);
            _switchBarEl = bar;
            return bar;
        }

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
            ensureSwitchBar().appendChild(wrap);
            _levelSwitchEl = wrap;
            return wrap;
        }

        // 所有有级数词汇的主题都显示级数选择（不再仅 3 个主题）
        function syncLevelSwitch() {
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
        }

        function closeLevelPicker() {
            document.getElementById('level-picker-overlay')?.remove();
        }
        function closeStylePicker() {
            const pop = document.getElementById('style-picker-overlay');
            // 只收起不移除：切换玩法会重开本局并重建开关，移除会把刚生成的选项一起删掉
            if (pop) pop.style.display = 'none';
        }

        /** 糖葫芦样式级数选择：一根竖杆串起 N 个级数 + 随机；**原位置弹出** + 动态效果 */
        function ensureLevelPopStyle() {
            if (document.getElementById('level-pop-style')) return;
            const st = document.createElement('style');
            st.id = 'level-pop-style';
            st.textContent = '@keyframes levelPop{0%{opacity:0;transform:translateY(8px) scale(.92)}100%{opacity:1;transform:translateY(0) scale(1)}}';
            document.head.appendChild(st);
        }

        function openLevelPicker(topic, options, current, anchor) {
            closeLevelPicker();
            closeStylePicker();
            ensureLevelPopStyle();
            const host = anchor || (utils.$('game-screen') || document.body);
            // 年级级数有 10 档 + 随机，默认尺寸会超出手机一屏、随机档要滚动才看得到；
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
                if (!opt.random && state.get('currentLevelId') === targetId) { closeLevelPicker(); return; }
                exports.enterTopic(topic, opt.level, !!state.get('fighterMode'));
                showLevelToast(`已切换到${opt.label}，重新开始本关`);
                closeLevelPicker();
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
                        if (state.get('currentLevelId') === id) exports.showHint();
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
                closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeLevelPicker(); });
                pop.appendChild(closeBtn);
            }

            host.appendChild(pop);
            // 点外部关闭
            setTimeout(() => {
                const onDoc = (ev) => { if (!pop.contains(ev.target)) closeLevelPicker(); };
                document.addEventListener('click', onDoc, { once: true });
            }, 0);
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
        }

        // ================================================================
        //  游戏内呈现方式切换
        //  拼句：点击 / 拖拽 / 动态；找一找：动态 / 静态。
        //  主页不再重复放置全局开关，所有切换都在游戏内完成。
        // ================================================================
        const ORDER_STYLES = [
            { id: 'tap', name: '点击', label: '👆 点击' },
            { id: 'drag', name: '拖拽', label: '🧩 拖拽' },
            { id: 'dynamic', name: '动态', label: '🎬 动态' }
        ];
        const FIND_STYLES = [
            { id: 'dynamic', name: '动态', label: '🎬 动态' },
            { id: 'static', name: '静态', label: '🧊 静态' }
        ];
        let _orderSwitchEl = null;

        /** 按当前档位重开本关；随机级与普通级的还原规则所有切换共用。 */
        function currentLevelForRestart(topic) {
            return levelService.restartLevelFor(topic, state.get('currentLevelId'));
        }

        function restartCurrentLevel(topic) {
            exports.enterTopic(topic, currentLevelForRestart(topic), !!state.get('fighterMode'));
        }

        function isOrderTopic(topic) {
            const staticModes = App.get('staticModes');
            return !!(staticModes && typeof staticModes.isOrderedTopic === 'function'
                && staticModes.isOrderedTopic(topic));
        }

        /** 动态/静态 / 呈现方式开关的共用可见性与类型判定。 */
        function isPairWordTopic(topic) {
            return !!topic && (topic.playType === 'word-pair' || topic.type === 'word-pair');
        }

        function playStyleSwitchInfo(topic) {
            const isOrder = isOrderTopic(topic);
            const isPairWord = isPairWordTopic(topic);
            let modeId = state.get('currentMode');
            try {
                if (topic && modes && typeof modes.resolveModeId === 'function') modeId = modes.resolveModeId(topic);
            } catch (err) { console.warn('resolve mode for style switch failed', err); }
            const isFind = modeId === 'find' || modeId === 'static-find';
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
                'display:none','align-items:center','padding:4px',
                'border-radius:999px','background:rgba(255,255,255,.94)',
                'border:2px solid rgba(255,255,255,.9)',
                'box-shadow:0 6px 16px rgba(140,110,85,.18)'
            ].join(';');
            ensureSwitchBar().appendChild(wrap);
            _orderSwitchEl = wrap;
            return wrap;
        }

        function syncOrderSwitch() {
            const wrap = ensureOrderSwitch();
            const topic = state.get('currentTopic');
            const { isOrder, visible } = playStyleSwitchInfo(topic);
            if (!visible) {
                wrap.style.display = 'none';
                closeStylePicker();
                return;
            }
            const options = isOrder ? ORDER_STYLES : FIND_STYLES;
            const current = isOrder ? currentOrderStyle() : (state.get('playStyle') === 'static' ? 'static' : 'dynamic');
            wrap.setAttribute('aria-label', isOrder ? '拼句呈现方式' : '泡泡呈现方式');
            wrap.dataset.switchKind = isOrder ? 'order' : 'find';
            wrap.innerHTML = '';

            // 和「级数」一样：外露一颗按钮，点开才显示选项；选项按钮始终在 DOM 中
            // （隐藏在弹层里），外部读取 data-* / aria-pressed 仍能拿到当前玩法。
            const apply = (opt) => {
                if (current === opt.id) { closeStylePicker(); return; }
                try {
                    state.savePref(isOrder ? 'orderedStyle' : 'playStyle', opt.id);
                } catch (err) { console.error(err); return; }
                // 换呈现方式按新内核重开本局，避免两套渲染同时存在；档位还原规则共用。
                restartCurrentLevel(topic);
                showLevelToast(`已切换为${opt.name}，重新开始本关`);
                closeStylePicker();
            };

            const active = options.find(o => o.id === current) || options[0];
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.textContent = active.label + ' ▾';
            trigger.dataset.styleTrigger = '1';
            trigger.style.cssText = [
                'border:0','border-radius:999px','padding:7px 10px','font-size:0.9rem',
                'font-weight:700','line-height:1.1','cursor:pointer','white-space:nowrap',
                'background:linear-gradient(135deg,#FF9AA6,#FFB07E)','color:var(--ink-on-light)'
            ].join(';');
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                closeLevelPicker();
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
                const onDoc = (ev) => { if (!wrap.contains(ev.target)) closeStylePicker(); };
                document.addEventListener('click', onDoc, { once: true });
            }, 0);
            wrap.style.display = 'flex';
        }

        /** 底部「动态 / 静态」当前应选中的一侧（有序主题看 orderedStyle，其余看 playStyle） */
        function currentModeChoice(topic) {
            if (isOrderTopic(topic)) return currentOrderStyle() === 'dynamic' ? 'dynamic' : 'static';
            return state.get('playStyle') === 'static' ? 'static' : 'dynamic';
        }

        /** 近义词 / 反义词组合主题：同一关卡内切换题库。 */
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
            utils.qsa('#mode-speed-bar .btn[data-mode]').forEach(btn => {
                btn.style.display = modeVisible ? '' : 'none';
                btn.classList.toggle('selected', modeVisible && btn.getAttribute('data-mode') === current);
            });

            const pairRelationSwitch = utils.$('pair-relation-switch');
            const pairRelation = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            if (pairRelationSwitch) pairRelationSwitch.style.display = pairRelationVisible ? 'inline-flex' : 'none';
            utils.qsa('#pair-relation-switch .btn').forEach(btn => {
                const selected = pairRelationVisible && btn.getAttribute('data-pair-relation') === pairRelation;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
            });
        }

        /**
         * 底部动态/静态切换的唯一入口。
         * 有序拼句主题写 orderedStyle，其余主题写 playStyle；切换后按新内核重开本关。
         */
        exports.setCurrentMode = function (mode) {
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
            restartCurrentLevel(topic);
        };

        /** 近义词 / 反义词切换：保留级数，按当前选择重开本关。 */
        exports.setPairRelation = function (relation) {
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
            if (state.get('gameActive')) restartCurrentLevel(topic);
        };

        // ================================================================
        //  游戏主流程
        // ================================================================

        /** 开始一局（皮肤在内部随机，战斗机玩法不再由外部强制） */
        exports.startGame = function () {
            rushTimer.clear();
            // 上一局的飞行物（含暂停时被冻结的节点）、静态层、朗读、临时节点全部清掉
            teardown.stopGameSurface({ transientSelector: '.missile', hintHidden: true });
            _currentTarget = null;
            _locked = false;
            _recentTargetTexts = [];
            newSession();
            ui.cancelSettingsPause?.();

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
            const isMathTopic = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
            const math = App.get('math');
            if (isMathTopic) {
                if (math && math.startSession) math.startSession(topic);
            } else if (math && math.teardown) {
                math.teardown();
            }

            // v2.7：按关卡配置决定本局目标数 / 过关线 / 音效包
            const levels = config.LEVELS || [];
            const level = (_selectedLevelId && levels.find(l => l.levelId === _selectedLevelId))
                       || levels.find(l => l.levelId === topic.levelId)
                       || levels.find(l => l.categoryId === topic.id)
                       || null;
            state.set('targetTotal', resolveTargetTotal(level));
            state.set('passRate', (level && level.passRate) || config.PASS_RATE);
            state.set('currentLevelId', _selectedLevelId || (level && level.levelId) || `${topic.id || 'level'}-lv1`);
            if (level && level.soundPackId) audio.setSoundPack(level.soundPackId);

            let items = [...topic.items];
            // 数学题池按「热身 → 主战 → Boss」的顺序生成，不能打乱；
            // 其它主题仍然洗牌，保持原有随机性。
            if (!isMathTopic) utils.shuffle(items);
            state.set('gameItems', items);
            state.set('targetPool', [...items]);

            // 隐藏临时 UI
            teardown.hideOverlays();
            teardown.clearPhraseUi();

            // 每局随机一款本地字体；字体加载完成后只重测布局，不重新出题。
            App.get('gameFonts')?.applyRandomGameFont?.();

            // 每次开局从全部皮肤中随机一款（含天空/飞机皮肤）。
            // 飞机只是飞行物的外观，不再绑定战斗机导弹玩法；玩法统一为直接点泡泡。
            state.set('fighterMode', false);
            const skins = config.SKINS || [];
            const access = App.get('access');
            const allowedSkins = access ? access.filterAllowed(skins) : skins;
            const skinPool = allowedSkins.length ? allowedSkins : skins;
            let skinToApply = null;
            if (level && level.skinId && level.skinId !== 'default') {
                skinToApply = skinPool.find(s => s.id === level.skinId) || null;
            }
            // 用户在设置里锁定的场景优先于随机；关卡自带 skinId 仍最优先
            const skinPref = state.get('skinChoice');
            if (!skinToApply && skinPref && skinPref !== 'random') {
                skinToApply = skinPool.find(s => s.id === skinPref) || null;
            }
            if (!skinToApply && skinPool.length) skinToApply = utils.randPick(skinPool);
            applySkin(skinToApply);

            // v2.9：每局刷新拓展玩法（找不同/限时随机），并在开局提示当前玩法
            modes.beginVariantSession?.();
            const variantMeta = modes.getVariantMeta?.(modes.currentVariantId?.());
            if (variantMeta && variantMeta.id !== 'find') {
                showLevelToast(`🎲 本局玩法：${variantMeta.name} · ${variantMeta.hint}`);
            }

            ui.updateGameDisplay();
            ui.showScreen('game-screen');
            ui.updateCoinDisplay();
            exports.pickNewTarget();
            // 先让底部开关/级数按钮完成布局，再计算动态轨道和出生点；
            // 否则首批泡泡会按“开关隐藏”时的安全区生成，随后被新出现的开关遮住。
            syncLevelSwitch();
            syncOrderSwitch();
            syncModeBar();
            // 静态玩法不使用持续生成引擎：批次由 staticLayout 在 pickNewTarget 内重建
            if (!isStaticRunner()) {
                spawn.startContinuousSpawn();
                requestAnimationFrame(() => {
                    if (state.get('gameActive') && !state.get('paused')) spawn.reflowVisible?.();
                });
            }
            events.emit('game:start');
        };

        /** 选新目标 — 核心入口 */
        exports.pickNewTarget = function () {
            if (!state.get('gameActive') || state.get('paused')) return;

            // 达成目标数 → 结算（不再依赖词库是否用完）
            const total = currentTargetTotal();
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

            // 数学题换题：不清屏。上一题选项标记为「过期」后继续飞走，
            // 新题选项连续补入，画面上始终有泡泡流动（点击过期泡泡不计对错）。
            const isMathTopic = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
            if (isMathTopic) App.get('math')?.expireOldChoices?.();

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
            // 拼词语必须唯一可判：清掉上一题残留选项，避免两个部分分别能组成别的词造成歧义。
            if (state.get('currentMode') === 'pair-word') spawn.clearFlyingItems?.();
            // 换题时可能沿用上一句留下的同名飞行词，同样需要当前答案的回收保护。
            spawn.promoteCurrentNeed?.();
            // 限时冲刺：为本题重启倒计时（其它玩法内部会直接跳过）
            rushTimer.start();

            exports.updateTargetDisplay();
            utilsGame.updateBuildHints();
            // 先让「换一个」就位：静态布局要实测它的下沿来计算安全区
            exports.showSkipButton();
            // 静态玩法：新目标 → 重建整批（点选泡泡 / 排序槽位）
            const staticLayout = App.get('staticLayout');
            if (isStaticRunner()) {
                // 静态玩法不使用战斗机输入通道，避免两套点击/命中同时生效
                if (state.get('fighterMode')) {
                    state.set('fighterMode', false);
                    teardown.disableFighter();
                }
                staticLayout.renderBatch();
            } else {
                // 动态拼句 / 数学：换题后请求成批补发
                if (state.get('currentMode') === 'build' || state.get('currentMode') === 'math') {
                    spawn.requestRefill?.();
                }
            }
            hints.showHint();
            ui.updateGameDisplay();

            // 声音优先：拼一拼/静态排序读整句；找一找 / 配一配 / 静态点选读目标
            if (state.get('currentMode') === 'build' || state.get('currentMode') === 'static-order') {
                // 学古诗：**只念当前一句**，不全念完；整首诗完成后再整首重读（见 static-layout.finishSequence）
                const poemLine = currentPoemLineText();
                const speakText = poemLine != null ? poemLine : modes.displayTextFor(target);
                audio.speakIdiom(speakText, state.get('language') === 'en' ? 'en-US' : 'zh-CN');
            } else {
                exports.runWhenActive(() => exports.replayTarget(), 250);
            }

            events.emit('target:change', _currentTarget);
        };

        /** 跳过当前目标（不计分、不扣分） */
        exports.skipCurrentTarget = function () {
            if (!state.get('gameActive') || state.get('paused') || _locked) return;
            rushTimer.clear();
            state.set('skipCount', (state.get('skipCount') || 0) + 1);
            showLevelToast('🔄 已换一题（不影响准确率）');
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
            teardown.clearLevelToast();
            newSession();
            teardown.stopGameSurface({ hintHidden: true });
            App.get('math')?.teardown?.();
            rushTimer.clear();
            _currentTarget = null;
            _locked = true;
            teardown.clearGameSkin();
            teardown.clearPhraseUi();
            App.get('gameFonts')?.clearGameFont?.();

            // 金币落盘
            state.saveCoins();

            // 清理临时界面（暂停/结算/设置面板）再切回菜单，避免残留遮罩
            teardown.hideOverlays();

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
                el.className = 'end-stars';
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
            rushTimer.clear();
            newSession();
            teardown.stopGameSurface();
            _currentTarget = null;
            _locked = true;

            const done = state.get('correctOnce');
            const total = currentTargetTotal();
            // 准确率只统计主动点错；漏点按既有设计不惩罚，也不进入分母
            const wrongClicks = _wrongClicks;
            const skipped = state.get('skipCount') || 0;
            // 「换一个」不计入准确率：它只是换题，不是答错。孩子遇到不会的题主动跳过时
            // 不应被当成错误惩罚，否则会诱导乱点刷题。分母只统计真实作答（答对+点错）。
            const attempts = done + wrongClicks;
            const accuracy = attempts > 0 ? done / attempts : 1;
            const percent = Math.round(accuracy * 100);
            const pass = accuracy >= (state.get('passRate') || config.PASS_RATE);
            const stars = calcStars(percent);
            teardown.hideSkipButton();
            state.set('paused', false);
            teardown.hideOverlays(['pause-screen', 'settings-panel']);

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
            else if (pass) title = `✨ 通过！准确率 ${percent}%（点错 ${wrongClicks} 次${skipped ? `，跳过 ${skipped} 次` : ''}）`;
            else title = `💪 继续加油！准确率 ${percent}%（点错 ${wrongClicks} 次${skipped ? `，跳过 ${skipped} 次` : ''}）`;

            utils.$('end-title').textContent = title;
            const starEl = ensureEndStars();
            starEl.textContent = stars > 0
                ? '★'.repeat(stars) + '☆'.repeat(3 - stars)
                : '☆☆☆';
            utils.$('end-score').textContent = percent + ' / 100';
            utils.$('end-coins').textContent = state.get('coins');
            utils.$('end-streak').textContent = state.get('maxStreak');
            utils.$('end-screen').classList.remove('hidden');

            App.get('math')?.endSession?.({ percent, pass, done, total, stars, accuracy, wrongClicks });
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
            const desiredPeak = reduce ? 1.08 : 1.35;
            // 所有点击放大共用同一边界保护：左右 / 上下边缘都不能把放大卡片推出屏幕。
            const layout = App.get('layout');
            const popFit = layout && typeof layout.computePopFit === 'function'
                ? layout.computePopFit(el.getBoundingClientRect(), {
                    left: 0,
                    top: 0,
                    width: window.innerWidth,
                    height: window.innerHeight,
                }, desiredPeak, 4)
                : { scale: desiredPeak, translateX: 0, translateY: 0 };
            const popScale = String(popFit.scale);
            const popTranslate = `${Number(popFit.translateX || 0).toFixed(2)}px ${Number(popFit.translateY || 0).toFixed(2)}px`;
            const anims = [];

            if (typeof el.animate === 'function') {
                try {
                    const pop = el.animate(
                        [
                            { scale: '1', translate: '0px 0px' },
                            { scale: popScale, translate: popTranslate },
                        ],
                        { duration: Math.max(1, popMs), easing: 'cubic-bezier(.2, 1.5, .4, 1)', fill: 'forwards' }
                    );
                    anims.push(pop);
                    _hitAnims.add(pop);
                } catch (err) {
                    el.style.scale = popScale;
                    el.style.translate = popTranslate;
                }
            } else {
                // 旧浏览器无 WAAPI：退化为独立 scale 属性定格（仍不与 transform 动画冲突）
                el.style.scale = popScale;
                el.style.translate = popTranslate;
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
        /**
         * 数学作答统一出口：飞行选项、算式拼图、分饼面板都走这里，
         * 保证计分、错题与换题节奏完全一致。
         * @param {boolean} correct 是否答对
         * @param {Element} [element] 用于命中/抖动反馈的节点
         * @param {string} [errorTag] 面板自定义错误标签
         */
        exports.resolveMathTarget = function (correct, element, errorTag) {
            if (state.get('gameActive') === false || state.get('paused') || _locked) return;
            const math = App.get('math');
            if (correct) {
                _locked = true;
                const awarded = utilsGame.awardCorrect(state.get('streak'));
                math?.onCorrect?.(awarded.coins);
                if (element) effects.celebrateHit(element);
                audio.playSound('success');
                if (element && element.classList && element.classList.contains('flying-item')) {
                    popOutFlying(element);
                }
                // 答对瞬间把本题其余选项淡化为「过期」，它们继续飞走；新题选项随后连续补入，不清屏
                math?.expireOldChoices?.();
                // 数学是纯选项流星雨：缩短换题等待，配合短补发延迟让泡泡连续不断档
                exports.runWhenActive(exports.pickNewTarget, 300);
            } else {
                const outcome = math?.onWrong?.(state.get('mathQuestion'), { _errorTag: errorTag || '计算错' })
                    || { shielded: false };
                if (!outcome.shielded) {
                    _wrongClicks += 1;
                    utilsGame.awardWrong();
                    state.set('targetSpawnMiss', 1);
                }
                if (element) effects.showFail(element);
                audio.playSound('fail');
                exports.runWhenActive(exports.replayTarget, 550);
            }
        };

        /**
         * 答对后随机报一个“相关词语”，帮助孩子理解该内容用在哪些词里。
         * - 学汉字（zh-chars）：单字答对后从该字的 `words` 组词里随机报一个；
         *   组词在生成阶段已按该字拼音严格匹配（多音字如 乐[lè] 只会配 快乐/欢乐，不串到 音乐[yuè]）；
         * - 学拼音（zh-pinyin）：拼音答对后从该拼音的 `words` 相关词语里随机报一个，
         *   让小朋友知道这个拼音用于什么用途；每个拼音提供多个相关词，答对时随机播放一个；
         *   （拼音本身在题面按标准拼音来拼读，不读示例汉字；见 updateTargetDisplay）
         * - 报词在 success 音效之后播放，并把换题推迟到报词读完，避免被下一题出题朗读打断。
         * @returns {number|null} 需要推迟的换题毫秒数；未触发报词返回 null
         */
        function announceCharWord(item) {
            if (state.get('language') !== 'zh') return null;
            const topic = state.get('currentTopic') || {};
            // 学汉字：单字答对后报组词；学拼音：拼音答对后报一个相关词语（多选随机一个）
            const isCharTopic = topic.id === 'zh-chars' || topic.key === 'chars';
            const isPinyinTopic = topic.id === 'zh-pinyin' || topic.key === 'pinyin';
            if (!isCharTopic && !isPinyinTopic) return null;
            // 只针对「单个汉字」题（拼音/数字等同为 single 但没有 words 字段）
            const words = item && item.words;
            if (!Array.isArray(words) || words.length === 0) return null;
            if (isCharTopic && Array.from(String((item && item.text) || '')).length !== 1) return null;

            // 多个相关词语：答对时随机播放一个
            const picked = words[Math.floor(Math.random() * words.length)];
            const wordText = picked && (picked.text || picked.word);
            if (!wordText) return null;

            // success 音效约 0.4s，留出后开始报词
            const speakDelay = 650;
            // 朗读时长估算：每字约 330ms + 尾部缓冲；换题在此之后，下一题出题朗读再 +250ms，不会重叠
            const charCount = Array.from(wordText).length;
            const speakMs = 450 + charCount * 330;
            const nextDelay = speakDelay + speakMs + 120;

            exports.runWhenActive(() => {
                if (!state.get('gameActive') || state.get('paused')) return;
                audio.speak(wordText, 'zh-CN');
            }, speakDelay);

            return nextDelay;
        }

        /**
         * 拼词语（pair-word）：**拼写正确后，念一下当前拼写正确的词语**。
         * 选齐所有部分（match-correct）后，朗读拼成的完整词语；把换题顺延到念完，不被下一题朗读打断。
         * 中英都支持（zh-CN / en-US）；三字词 / 两字词 / 英文复合词均读完整词。
         * @returns {number|null} 需要推迟的换题毫秒数；非 pair-word 或无词返回 null
         */
        /** 拼词语成功：完整词 + 中文意思；只在 `match-correct` 时调用，不影响下一步提示。 */
        function renderPairWordSuccess(wordText, item) {
            const render = App.get('render');
            const targetEl = utils.$('target-text');
            const box = utils.$('target-display')?.querySelector('.target-box');
            if (targetEl) {
                targetEl.textContent = wordText;
                targetEl.dataset.plainText = wordText;
                targetEl.dataset.speakText = wordText;
                fitTargetText(targetEl);
            }
            const meaning = render && typeof render.chineseMeaning === 'function'
                ? render.chineseMeaning(item || {}) : '';
            if (!meaning || !box) {
                hints.relayout?.();
                return;
            }
            const meaningEl = document.createElement('span');
            meaningEl.id = 'pair-word-meaning';
            meaningEl.className = 'sentence-zh sentence-zh-break pair-word-meaning';
            meaningEl.textContent = meaning;
            const replayBtn = document.getElementById('replay-btn');
            if (replayBtn && replayBtn.parentNode === box) box.insertBefore(meaningEl, replayBtn);
            else box.appendChild(meaningEl);
            // 横屏/矮视口下题面框是 flex 行：加标记改竖排，避免释义挤在同一行把长词压裁切
            box.classList.add('has-pair-meaning');
            hints.relayout?.();
        }

        function announcePairWord() {
            if (state.get('currentMode') !== 'pair-word') return null;
            const wordText = state.get('pairWordText');
            if (!wordText) return null;
            const speakText = state.get('pairWordSpeakText') || wordText;
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
            renderPairWordSuccess(String(wordText), state.get('currentTarget') || {});
            if (utils.$('target-text')) utils.$('target-text').dataset.speakText = String(speakText);
            const speakDelay = 650;
            const charCount = Array.from(String(wordText)).length;
            // 英文按词长留余量；中文每字约 330ms
            const speakMs = 450 + charCount * (lang === 'en-US' ? 260 : 330);
            const nextDelay = speakDelay + speakMs + 120;
            exports.runWhenActive(() => {
                if (!state.get('gameActive') || state.get('paused')) return;
                audio.speak(speakText, lang, { kind: 'word' });   // 拼词语：成功后整个词读一遍
            }, speakDelay);
            return nextDelay;
        }

        /** 飞行物点击入口 — 分发到 modes 判断 */
        exports.handleFlyingClick = function (element, item, displayText) {
            if (state.get('paused') || !state.get('gameActive')) return;
            if (element.classList.contains('already-clicked')) return;
            if (_locked) return;
            // 双重检查：优先用闭包变量， fallback 到 state
            if (!_currentTarget && !state.get('currentTarget')) return;

            const result = modes.handleClick(element, item, displayText);
            switch (result) {
                case 'stale':
                    // 上一题的过期选项：静默忽略，不计对也不计错，保持当前题流程
                    break;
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
                    if (isStaticRunner()) staticLayout.clear();
                    // 学汉字答对后随机报一个组词；读完再换题，避免被下一题朗读打断。
                    // 未触发（非单字 / 非汉字主题）时沿用默认 850ms。
                    const wordDelay = announceCharWord(item) || announcePairWord();
                    exports.runWhenActive(exports.pickNewTarget, wordDelay || 850);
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
                case 'pair-word-step': {
                    // 拼词语（三字词）：选中一个正确部分，还剩一个待选；不加分不扣分，继续选
                    effects.celebrateHit(element);
                    audio.playSound('success');
                    const staticLayout = App.get('staticLayout');
                    if (isStaticRunner()) {
                        // 静态拼词语：换出本轮安全选项，只保留当前仍需选择的部分。
                        staticLayout.clear();
                        staticLayout.renderBatch();
                    } else {
                        popOutFlying(element);
                    }
                    exports.runWhenActive(exports.updateTargetDisplay, 60);
                    break;
                }
                case 'math-correct':
                    exports.resolveMathTarget(true, element);
                    break;
                case 'math-wrong':
                    exports.resolveMathTarget(false, element, item && (item._errorTag || item.errorTag));
                    break;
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

        /** 乘法题提示：初级语音报答案，其它档只报题面自己想 */
        function mulHintText(item) {
            const lv = state.get('currentTopic')?.level || 0;
            const tier = lv === 1 ? '初级' : (lv === 2 ? '中级' : (lv === 3 ? '高级' : '随机'));
            const speech = (item && item.speakAnswer) ? '语音报答案，跟着念' : '不报答案，自己想';
            return `✖️ 乘法口诀 · ${tier}（${speech}）`;
        }

        /**
         * 标准拼音规范化（朗读用）：保留标准拼音拼写，只做最小清洗——
         * ü/Ü → v? 不，学拼音用 ü；统一小写、去首尾空白；不改写声母/韵母、不读示例字。
         */
        function standardPinyin(text) {
            return String(text == null ? '' : text).trim().toLowerCase();
        }

        /** 学古诗：当前应朗读的“当前一句”（非诗 / 完成后返回 null） */
        function currentPoemLineText() {
            try {
                const staticModes = App.get('staticModes');
                const order = staticModes && typeof staticModes.getOrderData === 'function' ? staticModes.getOrderData() : null;
                if (order && order.isPoem && !order.done && Array.isArray(order.lines) && order.lines.length) {
                    const idx = Math.max(0, Math.min(order.lineIdx || 0, order.lines.length - 1));
                    const line = order.lines[idx];
                    return line ? String(line.text || '').trim() : null;
                }
            } catch (e) { /* ignore */ }
            // 动态拼句（orderedStyle=dynamic）学古诗：当前句取 buildLines[buildLineIdx]
            try {
                if (state.get('currentMode') === 'build') {
                    const lines = state.get('buildLines') || [];
                    const idx = Math.max(0, Math.min(state.get('buildLineIdx') || 0, lines.length - 1));
                    if (lines.length && Array.isArray(lines[idx].tokens)) {
                        const lang = state.get('language') === 'en' ? ' ' : '';
                        const t = lines[idx].tokens.join(lang);
                        if (t) return t;
                    }
                    const ch = state.get('phraseChars') || [];
                    if (ch.length) return ch.join(state.get('language') === 'en' ? ' ' : '');
                }
            } catch (e) { /* ignore */ }
            return null;
        }

        /** 更新目标大字 / 模式提示 */
        exports.updateTargetDisplay = function () {
            const render = App.get('render');
            const item = state.get('currentTarget');
            const targetEl = utils.$('target-text');
            const labelEl = utils.$('target-label');
            const mode = state.get('currentMode');
            document.getElementById('pair-word-meaning')?.remove();   // 旧题中文意思不带到新题
            utils.$('target-display')?.querySelector('.target-box')?.classList.remove('has-pair-meaning');
            if (mode !== 'build') utils.$('target-display')?.style.removeProperty('top');
            if (targetEl) targetEl.dataset.speakKind = '';   // 防止 match / pair-word 等早返回分支沿用上一题 kind
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';

            // 顶部模式说明（始终跟随模式）
            const matchRel = state.get('pairRelation') === 'synonym' ? 'synonym' : 'antonym';
            // 找一找只保留题目本身；动态 / 静态都不再显示冗长的「听一听，找到」说明。
            const hideFindPrompt = mode === 'find' || mode === 'static-find';
            // 拼词语：**只提示一个字**，选另外一个或两个字拼成词语
            const pwForward = state.get('pairWordDirection') !== 'backward';
            const pwNeed = state.get('pairWordNeedCount') || 1;
            const pwPicked = state.get('pairWordPicked') || 0;
            const pwLeft = Math.max(0, pwNeed - pwPicked);
            let pwLabel;
            if (pwNeed >= 2) {
                // 三字词：提示一个，按顺序选另外两个；已选一个后只剩一个
                pwLabel = pwPicked >= 1
                    ? '🧩 拼词语 · 再点一个，拼成词语：'
                    : '🧩 拼词语 · 点出另外两个字，拼成词语：';
            } else {
                pwLabel = '🧩 ' + (pwForward ? '下一个：' : '第一个：');
            }
            const pwHint = pwNeed >= 2
                ? `🧩 拼词语 · 只提示一个字，再选 ${pwLeft || pwNeed} 个字拼成词语`
                : '🧩 拼词语 · 选出能和题面组成词语的另一半';
            // 静态拼句的题面上方不再写说明句：槽位序号与底部计数已经提示了
            const staticModes = App.get('staticModes');
            const tapStyle = !!(staticModes && typeof staticModes.isTapStyle === 'function' && staticModes.isTapStyle());
            if (labelEl) {
                labelEl.style.display = hideFindPrompt ? 'none' : '';
                labelEl.textContent = mode === 'match'
                    ? (matchRel === 'synonym' ? '✨ 找近义词：' : '↔️ 找反义词：')
                    : (mode === 'pair-word' ? pwLabel
                    : (mode === 'math'
                        ? (item && item.mulTable ? mulHintText(item) + '：'
                            : (item && item.boss ? '👾 Boss 挑战 · 多步计算：'
                                : (item && item.form === 'puzzle' ? '🧩 拼一拼，凑出目标：'
                                    : (item && item.form === 'pizza' ? '🍕 分饼实验室 · 选出正确的分数：'
                                        : (item && item.review ? '📚 错题复习 · 算一算：' : '🧮 算一算，点出答案：')))))
                        : ({
                            find: '',
                            // odd: '👀 找出不一样的：',
                            rush: '⚡ 限时！找到：',
                            build: '🧩 听一听，拼一拼：',
                            'static-find': '',
                            'static-order': ''
                        }[mode] || '')));
            }
            const modeHint = utils.$('mode-hint');
            if (modeHint) {
                if (mode === 'dialogue') {
                    modeHint.textContent = '🗣️ 英语对话 · 选出最合适的回应';
                } else modeHint.textContent = mode === 'match'
                    ? (matchRel === 'synonym' ? '✨ 近义词' : '↔️ 反义词')
                    : (mode === 'pair-word'
                        ? pwHint
                        : (mode === 'math'
                        ? (item && item.mulTable ? mulHintText(item) + '，点出正确的得数'
                            : (item && item.form === 'puzzle' ? '🧩 算式拼图 · 点数字和符号，拼出目标'
                                : (item && item.boss ? '👾 Boss · 两个运算，先乘除后加减'
                                    : (item && item.form === 'pizza' ? '🍕 分饼实验室 · 先看图，再选分数'
                                        : (item && item.review ? '📚 错题星球 · 复习一次，掌握更牢' : '🧮 答案流星雨 · 点出正确的得数')))))
                        : ({
                            find: '🔍 找一找 · 点出听到的',
                            odd: '👀 火眼金睛 · 找出和其他不同的那个',
                            rush: '⚡ 限时冲刺 · 快！在时间内点出目标',
                            build: '🧩 拼一拼 · 按顺序点出',
                            'static-find': '🫧 静态点选 · 点出听到的',
                            'static-order': tapStyle ? '👆 依次点泡泡 · 按顺序拼句' : '🧩 拖拽排序 · 按顺序拖进方框'
                        }[mode] || '🔍 找一找')));
            }

            if (!item || !targetEl) return;

            // 字母朗读使用单独的慢速参数；例词 Apple/Bear 等永远不进入朗读文本。
            const alphabetSpeech = state.get('language') === 'en' && modes
                && typeof modes.isAlphabetItem === 'function' && modes.isAlphabetItem(item);
            const topicId = state.get('currentTopic')?.id;
            const pinyinSpeech = state.get('language') === 'zh'
                && (topicId === 'zh-pinyin' || topicId === 'zh-numbers');
            const wordSpeech = topicId === 'en-words' || topicId === 'en-common';
            const sentenceSpeech = topicId === 'en-sentences';
            targetEl.dataset.speakKind = (alphabetSpeech || pinyinSpeech)
                ? 'alphabet'
                : (sentenceSpeech ? 'sentence' : (wordSpeech ? 'word' : ''));

            // 数学：题面常驻显示算式；分数用上下结构，Boss/拼图用不同题面
            if (mode === 'math') {
                if (item.promptHTML) {
                    targetEl.innerHTML = item.promptHTML;
                    targetEl.dataset.plainText = item.prompt || item.text || '';
                } else {
                    targetEl.textContent = item.prompt || item.text || '';
                    targetEl.dataset.plainText = targetEl.textContent;
                }
                targetEl.classList.toggle('math-boss-prompt', !!item.boss);
                targetEl.dataset.speakText = item.promptSpeak || targetEl.dataset.plainText || '';
                fitTargetText(targetEl);
                return;
            }

            if (mode === 'match') {
                const prompt = state.get('pairPromptChar');
                const pinyin = state.get('pairPromptPinyin');
                targetEl.innerHTML = pinyin ? render.makeRuby(prompt, pinyin) : prompt;
                targetEl.dataset.plainText = prompt;
                // 只朗读题面这个词；「反义词 / 同义词」提示只显示在文字标签上，不进入语音
                targetEl.dataset.speakText = prompt;
                fitTargetText(targetEl);
                return;
            }

            if (mode === 'pair-word') {
                // 拼词语：题面是词语的一部分；红色 ? 标出还需要选择的前 / 后位置。
                const prompt = state.get('pairWordPrompt') || '';
                const pinyin = state.get('pairWordPromptPinyin') || '';
                const parts = state.get('pairWordParts') || [];
                const rawHintIndex = Number(state.get('pairWordHintIndex'));
                const hintIndex = Number.isInteger(rawHintIndex) ? rawHintIndex : parts.indexOf(prompt);
                const answerQueue = state.get('pairWordAnswerQueue') || [];
                const picked = state.get('pairWordPicked') || 0;
                const remaining = answerQueue.slice(picked);
                const missingIndexes = remaining
                    .map(part => Number(part && part.index))
                    .filter(Number.isFinite);
                const direction = state.get('pairWordDirection');
                const needsBefore = missingIndexes.length
                    ? (hintIndex >= 0 && missingIndexes.some(index => index < hintIndex))
                    : direction === 'backward';
                const needsAfter = missingIndexes.length
                    ? (hintIndex >= 0 && missingIndexes.some(index => index > hintIndex))
                    : direction === 'forward';

                targetEl.innerHTML = render.pairWordPromptHTML(prompt, pinyin, {
                    before: needsBefore,
                    after: needsAfter
                });
                targetEl.dataset.plainText = prompt;
                targetEl.dataset.speakText = prompt;
                fitTargetText(targetEl);
                return;
            }

            // 英语对话：题面在 dialogue 面板内，顶部大字保持空白，避免重复显示。
            if (mode === 'dialogue') {
                targetEl.innerHTML = '';
                targetEl.dataset.plainText = '';
                targetEl.dataset.speakText = App.get('dialogue')?.currentPromptText?.() || '';
                return;
            }

            // 拼一拼 / 静态排序：默认纯语音出题，顶部不显示答案（槽位面板负责展示）；
            // 开启「题面常显」后必须给出可见题面，否则听障 / 看读儿童完全无法作答。
            if (mode === 'build' || mode === 'static-order') {
                const fullText = modes.displayTextFor(item);
                // 整首诗点完后强制显示整首（温习），不依赖“题面常显”开关
                const orderData = (mode === 'static-order') ? (App.get('staticModes')?.getOrderData?.() || null) : null;
                const poemDone = !!(orderData && orderData.isPoem && orderData.done);
                utils.$('game-screen')?.classList.toggle('order-hint-visible', hints.shouldShowHintAlways() || poemDone);
                if (hints.shouldShowHintAlways() || poemDone) {
                    // 古诗按当前句提示（整首直接摆出会让逐句排序失去意义）
                    const order = App.get('staticModes')?.getOrderData?.();
                    const buildChars = state.get('phraseChars') || [];
                    let shown = fullText;
                    const joinTokens = tokens => state.get('language') === 'en'
                        ? tokens.join(' ')
                        : tokens.join('');
                    if (mode === 'static-order' && order && order.isPoem && order.done) {
                        // 整首诗点完后：把整首诗显示出来
                        shown = order.targetText || fullText;
                    } else if (mode === 'static-order' && order && order.isPoem && Array.isArray(order.expected)) {
                        shown = joinTokens(order.expected);
                    } else if (mode === 'build' && buildChars.length) {
                        shown = joinTokens(buildChars);
                    }
                    targetEl.textContent = shown;
                    targetEl.dataset.plainText = shown;
                } else {
                    targetEl.innerHTML = '';
                    targetEl.dataset.plainText = '';
                }
                // 学古诗：朗读只读当前一句；整首完成后再整首重读
                const poemLine = (mode === 'static-order') ? currentPoemLineText() : null;
                targetEl.dataset.speakText = poemLine != null ? poemLine : fullText;
                return;
            }

            // 显示形态统一由 modes.displayTextFor 决定：字母随机、单词全小写、中文按繁体
            let targetText = modes.displayTextFor(item);

            const shownPinyin = render && typeof render.displayPinyin === 'function'
                ? render.displayPinyin(item) : item.pinyin;
            if (shownPinyin) {
                targetEl.innerHTML = render.makeRuby(targetText, shownPinyin);
            } else {
                targetEl.textContent = targetText;
            }
            targetEl.dataset.plainText = targetText;
            // 显示形态统一由 modes.displayTextFor 决定：字母随机、单词全小写、中文按繁体
            // 学拼音：dataset.speakText 存拼音字母（匹配本地音频 manifest），
            //         item.word（汉字例词）存作 audioFallback，音频失败时 TTS 用它兜底。
            // 学数字 / 汉字 / 成语：dataset.speakText 存 item.word 的中文读法，
            //         避免 TTS 把 "1/2" 念成 "一斜杠二"。
            // 英文显示随机大小写时按「显示形态」朗读，但学字母的朗读文本已在 modes.speakTextFor
            // 统一收敛为小写字母：屏幕是大写也只听字母名，不会出现 "capital X"。
            let speakText;
            if (topicId === 'zh-pinyin') {
                // 学拼音：**按标准拼音来拼读**——朗读拼音本身（标准音节/声母/韵母），
                // 不读示例汉字（例如 pinyin「en」不能读成「mén」，pinyin「g」不能读成「gē」）；
                // 听到拼音后，答对还会再随机报一个相关词语（见 announceRelatedWord）。
                speakText = standardPinyin(item.text || targetText);
                // 音频缺失时也只回退到“标准拼音文本”，绝不回退到示例汉字
                targetEl.dataset.audioFallback = speakText;
            } else if (modes && typeof modes.speakTextFor === 'function') {
                speakText = modes.speakTextFor(item, targetText);
            } else {
                speakText = (state.get('language') === 'en')
                    ? item.text
                    : (item.word ? item.word : targetText);
            }
            targetEl.dataset.speakText = speakText;
            fitTargetText(targetEl);
        };

        /** 题面在字体加载、切换等级或旋转后仍要完整显示，长词不能靠省略号截掉。 */
        function fitTargetText(targetEl) {
            const el = targetEl || utils.$('target-text');
            if (!el) return;
            const visuals = App.get('visuals');
            if (!visuals || typeof visuals.fitTextToWidth !== 'function') return;
            const display = utils.$('target-display');
            const box = display && display.querySelector('.target-box');
            const replay = utils.$('replay-btn');
            if (!display || !box || getComputedStyle(display).display === 'none') return;
            el.style.setProperty('--target-text-fit', '1');
            // 只处理纯文本单词/数字题；汉字 ruby 需要保留拼音排版，算式有自己的结构。
            if (el.querySelector('ruby, .math-frac, .math-fraction')) return;
            const mode = state.get('currentMode');
            // 拼句题面允许长句按词/字换成两行，不能用单词的单行测宽把整句压得过小。
            if (mode === 'build' || mode === 'static-order') return;
            const sr = utils.$('stage').getBoundingClientRect();
            const compactLandscape = window.innerHeight <= 520 && window.innerWidth > window.innerHeight;
            const maxDisplayW = Math.min(sr.width - 20, compactLandscape ? 470 : sr.width * 0.68);
            const replayW = replay && getComputedStyle(replay).display !== 'none'
                ? replay.getBoundingClientRect().width + 8 : 0;
            const cs = getComputedStyle(box);
            const textBoxStyle = getComputedStyle(el);
            const boxPad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 8;
            const cssTextMaxW = parseFloat(textBoxStyle.maxWidth);
            const avail = Math.max(56, Math.min(
                maxDisplayW - replayW - boxPad,
                Number.isFinite(cssTextMaxW) && cssTextMaxW > 0 ? cssTextMaxW : Infinity
            ));
            visuals.fitTextToWidth(el, avail, {
                floor: 0.55,
                property: '--target-text-fit',
                target: el
            });
        }
        exports.fitTargetText = fitTargetText;

        /** 字体 / 字宽变化：只重测现有内容，不重新出题、不清题面、不重新播报。 */
        exports.reflowFontMetrics = function () {
            const targetEl = utils.$('target-text');
            if (targetEl && getComputedStyle(targetEl.closest('.target-display') || targetEl).display !== 'none') {
                fitTargetText(targetEl);
            }
        };

        /** 设置里切换辅助显示后立即刷新场上泡泡标签，无需重开本局 */
        exports.refreshAuxLabels = function () {
            const render = App.get('render');
            if (!render || !render.bubbleLabelHTML) return;
            const pinyinOn = state.get('showPinyin') !== false;

            // 动态泡泡：find-card 的标签容器
            (state.get('flyingElements') || []).forEach(el => {
                if (!el || !el.isConnected || !el._itemData) return;
                const label = el.querySelector('.flying-label');
                if (!label || label.classList.contains('phrase-single-char')) return; // 拼句/配对由专用逻辑渲染
                label.innerHTML = render.bubbleLabelHTML(el._itemData, el.dataset.itemText);
            });
            // 静态点选泡泡
            utils.qsa('#static-layer .static-bubble').forEach(el => {
                const label = el.querySelector('.static-bubble-text');
                const item = el._itemData;
                if (!label || !item) return;
                label.innerHTML = render.bubbleLabelHTML(item, el.dataset.itemText);
            });

            // 动态拼句：槽位拼音与泡泡拼音共用同一个全局开关。
            utils.qsa('#phrase-slot-panel .phrase-slot').forEach((slot, i) => {
                let py = slot.querySelector('.slot-pinyin');
                const shownPinyin = pinyinOn ? String((state.get('phrasePinyins') || [])[i] || '').trim() : '';
                if (shownPinyin) {
                    if (!py) {
                        py = document.createElement('span');
                        py.className = 'slot-pinyin';
                        slot.appendChild(py);
                    }
                    py.textContent = shownPinyin;
                } else if (py) {
                    py.remove();
                }
            });

            // 拼句 / 配对等 phrase-single-char：单独同步 .hanzi-pinyin，保留原有汉字与特殊题面。
            utils.qsa('#flying-items .flying-label.phrase-single-char').forEach(label => {
                const cell = label.querySelector('.hanzi-cell');
                if (!cell) return;                         // 英文 token、数字、分数不是带拼音汉字卡
                const outer = label.parentElement;
                const item = (outer && outer._itemData) || null;
                let py = cell.querySelector('.hanzi-pinyin');
                const shownPinyin = pinyinOn && item && render.displayPinyin
                    ? String(render.displayPinyin(item) || '').trim() : '';
                if (shownPinyin) {
                    if (!py) {
                        py = document.createElement('span');
                        py.className = 'hanzi-pinyin';
                        cell.appendChild(py);
                    }
                    py.textContent = shownPinyin;
                } else if (py) {
                    py.remove();
                }
            });

            // 有序拼句 token：根据 data-pinyin + 全局开关即时增删 `.token-pinyin`。
            utils.qsa('#static-layer .static-token').forEach(el => {
                let py = el.querySelector('.token-pinyin');
                const shownPinyin = pinyinOn ? String(el.dataset.pinyin || '').trim() : '';
                if (shownPinyin) {
                    if (!py) {
                        py = document.createElement('span');
                        py.className = 'token-pinyin';
                        el.appendChild(py);
                    }
                    py.textContent = shownPinyin;
                } else if (py) {
                    py.remove();
                }
            });

            // 拼音显隐会改变卡片尺寸，重新测量静态 / 动态 / 槽位布局。
            App.get('staticLayout')?.relayout?.();
            App.get('spawn')?.reflowVisible?.();
            hints.relayout?.();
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
                btn.style.cssText = 'position:absolute;top:70px;right:16px;z-index:150;padding:12px 22px;border-radius:999px;border:3px solid #fff;background:linear-gradient(135deg,#FFC24B,#FFA94D);color:#8A5310;font-size:clamp(1.05rem,4vw,1.4rem);font-weight:800;cursor:pointer;box-shadow:0 6px 0 rgba(210,150,40,0.28),0 10px 20px rgba(255,169,77,0.35);';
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
            rushTimer.clear();   // 限时冲刺：暂停即停表，恢复后本题重新计时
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
            rushTimer.start();   // 限时冲刺：恢复后重启本题倒计时
            utils.qsa('.flying-item').forEach(el => {
                // 正在播放命中反馈的元素保持定格，避免恢复后继续飘走
                if (!el.classList.contains('hit-popping')) el.style.animationPlayState = 'running';
            });
            _hitAnims.forEach(a => { try { a.play(); } catch (e) {} });   // 恢复命中放大/淡出
            utils.$('game-screen')?.classList.remove('game-paused');
            utils.$('pause-screen')?.classList.add('hidden');
            utils.$('settings-panel')?.classList.add('hidden');
            // 静态玩法没有生成循环；恢复时不要启动动态流水线
            if (!isStaticRunner()) {
                const orientationRefilled = spawn.resumeAfterOrientationChange?.();
                spawn.startContinuousSpawn({ resupply: !!orientationRefilled });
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
            hints.showHint();
            // 英语对话：重听当前 A 的英文问句（不读中文）。
            if (state.get('currentMode') === 'dialogue') {
                App.get('dialogue')?.speakCurrent?.();
                return;
            }
            const el = utils.$('target-text');
            const text = (el && (el.dataset.speakText || el.dataset.plainText || el.textContent)) || '';
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
            // 数学：只读算式本身（九 减 三），不读“等于几/点出得数/拼一拼”等提示，且不复读
            if (state.get('currentMode') === 'math') {
                if (text) audio.speak(text, lang, { kind: 'math' });
                return;
            }
            // 拼词语：重听当前完整词，而不只听题面的一个部分。
            if (state.get('currentMode') === 'pair-word') {
                const wordText = state.get('pairWordSpeakText') || state.get('pairWordText') || text;
                if (wordText) audio.speak(wordText, lang, { kind: 'word' });
                return;
            }
            // 拼一拼 / 静态排序：重听整条成语、诗句或句子（用与显示一致的形态）
            if (state.get('currentMode') === 'build' || state.get('currentMode') === 'static-order') {
                if (text) audio.speakIdiom(text, lang);
                return;
            }
            if (text) {
                const kind = el && el.dataset.speakKind;
                const opts = kind ? { kind } : {};
                if (el && el.dataset.audioFallback) {
                    opts.audioFallback = el.dataset.audioFallback;
                }
                audio.speakTwice(text, lang, Object.keys(opts).length ? opts : undefined);
            }
        };

        /**
         * 显示并朗读全诗—— 在古诗最后一句完成后调用（动态拼句 / 静态排序共用）。
         * 整首诗只念一遍；念完（或兜底计时到）才换下一首，避免把整首读到一半掐断。
         */
        exports.showFullPoem = function (fullText) {
            if (!state.get('gameActive') || state.get('paused')) return;
            const targetEl = utils.$('target-text');
            const lang = state.get('language') === 'en' ? 'en-US' : 'zh-CN';
            const text = String(fullText || '').trim();
            if (targetEl) {
                targetEl.textContent = text;
                targetEl.dataset.plainText = text;
                targetEl.dataset.speakText = text;
                fitTargetText(targetEl);
            }
            // 整首温习时强制显示题面：不依赖「题面常显」，也不被高年级的提示隐藏规则挡掉
            utils.$('target-display')?.classList.remove('hint-hidden');
            utils.$('game-screen')?.classList.add('order-hint-visible');
            exports.lockCurrentTarget();

            let advanced = false;
            const goNext = () => {
                if (advanced) return;
                advanced = true;
                if (state.get('gameActive') && !state.get('paused')) exports.pickNewTarget();
            };
            if (text) {
                audio.speakIdiom(text, lang, {
                    onDone: () => exports.runWhenActive(goNext, 900)
                });
            }
            // 兜底：TTS 不可用 / 没有触发 onend 时，按字数估算朗读时长再换题
            const chars = text.replace(/[。，！？、；：\s]/g, '').length;
            exports.runWhenActive(goNext, Math.min(30000, 2500 + chars * 360));
        };

        // ================================================================
        //  初始化
        // ================================================================

        /** 数字键作答：取屏上未点击的飞行泡泡，按从左到右排序后映射 1~9 */
        function clickFlyingByNumber(n) {
            if (state.get('paused') || _locked || state.get('fighterMode')) return;
            const els = (state.all().flyingElements || [])
                .filter(el => el && el.isConnected && !el.classList.contains('already-clicked')
                    && !el.classList.contains('math-choice-expired'))
                .map(el => ({ el, x: el.getBoundingClientRect().left }))
                .sort((a, b) => a.x - b.x)
                .slice(0, 9);
            const hit = els[n - 1];
            if (!hit) return;
            const item = hit.el._itemData || { text: hit.el.dataset.itemText, emoji: '' };
            exports.handleFlyingClick(hit.el, item, hit.el.dataset.itemText);
        }

        /** Esc 返回：按最上层浮层 → 暂停 → 退出的顺序处理，保证返回路径可预期 */
        function handleEscape() {
            // 级数浮层 / 呈现方式浮层等临时弹层
            const pop = document.getElementById('level-picker-overlay') || document.getElementById('order-picker-overlay');
            if (pop && pop.isConnected) { pop.remove(); return; }
            // 设置面板：关闭并按来源恢复（源自游戏中暂停的设置会继续游戏）
            const settings = utils.$('settings-panel');
            if (settings && !settings.classList.contains('hidden')) { ui.closeSettingsPanel(); return; }
            if (!state.get('gameActive')) return;
            // 游戏中：Esc 只负责「暂停 / 继续」，不直接退出本局（避免孩子误触丢成绩）；
            // 退出统一走暂停面板的「返回菜单」或顶部「← 返回」（有进度时会二次确认）。
            exports.togglePause();
        }

        exports.init = function () {
            // 统一背景装饰：仅装饰、低层级、不拦截交互；动态 / 静态 / 级数共用。
            App.get('render')?.mountAmbientDecor?.(utils.$('stage'));
            rushTimer.configure({
                onTimeout: () => {
                    // 超时：算一次失误，但沿用"跳过"流程不计入答对数，避免卡关
                    _wrongClicks += 1;
                    utilsGame.awardWrong();
                    state.set('streak', 0);
                    showLevelToast('⏰ 时间到！换一题');
                    rushTimer.clear();
                    exports.skipCurrentTarget();
                }
            });
            // 题面宽度随字体加载、窗口尺寸和家长字号变化；这里只重测当前题，不重建游戏。
            let targetFitTimer = null;
            window.addEventListener('resize', () => {
                if (targetFitTimer) clearTimeout(targetFitTimer);
                targetFitTimer = setTimeout(() => {
                    if (state.get('gameActive') && !state.get('paused')) exports.fitTargetText();
                }, 120);
            });
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(() => exports.fitTargetText()).catch(() => {});
            }

            // 键盘快捷键
            document.addEventListener('keydown', e => {
                // 输入框/下拉框/按钮获得焦点时，让原生按键行为优先（避免 Space 误触按钮被劫持）
                const t = e.target;
                const typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
                if (typing) return;

                // Esc：全局返回键（浮层/设置/暂停/游戏）
                if (e.code === 'Escape') { e.preventDefault(); handleEscape(); return; }

                // 设置面板打开时不响应其余快捷键，避免绕过面板状态
                const settingsOpen = !utils.$('settings-panel')?.classList.contains('hidden');
                if (settingsOpen) return;

                // 空格：焦点在按钮上时交给按钮自己激活，不劫持为暂停
                const onButton = t && t.tagName === 'BUTTON';
                if (e.code === 'Space' && state.get('gameActive') && !onButton) {
                    e.preventDefault();
                    exports.togglePause();
                    return;
                }
                if (e.code === 'KeyR' && state.get('gameActive') && !state.get('paused')) {
                    exports.replayTarget();
                    return;
                }
                // 数字键 1~9：按屏幕从左到右直接点选对应的飞行泡泡
                if (/^Digit[1-9]$/.test(e.code) && state.get('gameActive') && !state.get('paused')) {
                    clickFlyingByNumber(parseInt(e.code.slice(5), 10));
                }
            });

            // ---- 游戏界面 ----
            bind('btn-toggle-pause', exports.togglePause);
            // 顶部「返回」：有进度时二次确认（4 秒内再点一次），避免误触丢失成绩；
            // 尚无作答进度时直接返回。暂停/设置只由右上角 ⏸️ 触发，避免热区语义混淆。
            let _exitConfirmUntil = 0;
            bind('btn-exit-game', function () {
                const progressed = (state.get('correctOnce') || 0) > 0 || (state.get('wrongAttempts') || 0) > 0;
                if (progressed && Date.now() > _exitConfirmUntil) {
                    _exitConfirmUntil = Date.now() + 4000;
                    showLevelToast('再点一次「返回」退出本局');
                    return;
                }
                _exitConfirmUntil = 0;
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

    });
})();