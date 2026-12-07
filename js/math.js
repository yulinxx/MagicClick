// ====== math.js — 数学玩法内核 + 能量条 + 学习报告（P1）======
// 玩法：答案流星雨。顶部显示算式，屏上飞过 3–4 个答案，点中正确得数。
// 只处理“数学题”的判定、会话统计与 UI；出题在 js/math-gen.js，通用计分复用 utilsGame。

(function () {
    'use strict';

    App.register('math', function (exports, App) {
        const state = App.get('state');
        const utils = App.get('utils');
        const audio = App.get('audio');
        const progress = App.get('progress');
        const modes = App.get('modes');
        const mathGen = App.get('mathGen');

        const ENERGY_MAX = 5;
        const OVERDRIVE_MS = 8000;
        const REVIEW_INTERVAL_MS = 10 * 60 * 1000;
        const SKILL_NAMES = {
            add: '加法', sub: '减法', mul: '乘法', div: '除法',
            'frac-add': '分数加法', 'frac-sub': '分数减法', 'frac-mixed': '分数综合',
            percent: '百分数', mixed: '综合', balance: '天平缺数'
        };

        let _overdriveTimer = null;
        let _toastTimer = null;

        function now() { return Date.now(); }
        function todayKey() {
            const d = new Date();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            return `${d.getFullYear()}-${mm}-${dd}`;
        }
        function isMathTopic(topic) {
            return !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
        }

        function onScreenTexts() {
            const set = new Set();
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected || el.classList.contains('already-clicked')) return;
                // 上一题残留的「过期选项」不算数：否则新题答案若与旧选项同文本会被误判为已存在而漏发
                if (el.classList.contains('math-choice-expired')) return;
                if (el.dataset && el.dataset.itemText) set.add(el.dataset.itemText);
            });
            return set;
        }

        /**
         * 把当前屏上的数学选项标记为「过期」：不清屏、继续按寿命飞走，
         * 但不再是当前题的有效选项（点击不计对错、不参与补发去重）。
         * 这样答对后画面上始终有泡泡连续流动，不会「答对就清屏」。
         */
        function expireOldChoices() {
            (state.all().flyingElements || []).forEach(el => {
                if (!el || !el.isConnected) return;
                if (!el.classList.contains('math-choice')) return;
                if (el.classList.contains('already-clicked')) return;
                el.classList.add('math-choice-expired');
                el.dataset.expired = 'true';
                // 暂停其动画进度：过期泡泡保持当前位置缓缓淡出，不再干扰新题阅读
                try { el.style.opacity = '0.28'; } catch (e) {}
                // 兜底清理：快速连续换题时，避免过期泡泡短时堆积过多占用画面
                if (!el._expireTimer) {
                    el._expireTimer = setTimeout(() => {
                        el._expireTimer = null;
                        if (!el.isConnected) return;
                        const list = state.all().flyingElements;
                        const idx = list.indexOf(el);
                        if (idx >= 0) list.splice(idx, 1);
                        el.remove();
                    }, 3500);
                }
            });
        }

        function getSession() {
            const s = state.get('mathSession');
            return (s && typeof s === 'object') ? s : null;
        }

        function ensureSession() {
            let s = getSession();
            if (!s) {
                s = {
                    startedAt: now(), correct: 0, wrong: 0, forgiven: 0, attempts: 0,
                    skills: {}, errorTags: {}, wrongOnCurrent: 0, reviewAdded: 0
                };
                state.set('mathSession', s);
            }
            return s;
        }

        function isOverdrive() {
            return now() < (state.get('mathOverdriveUntil') || 0);
        }

        // ================= 玩法内核 =================
        const MODE = {
            id: 'math',
            label: '算一算，点答案',
            detect(topic) { return isMathTopic(topic); },

            init(target) {
                state.set('mathQuestion', target || null);
                state.set('mathChoices', (target && target.choices) || []);
                state.set('targetSpawnMiss', 0);
                exports.onNewQuestion(target);
            },

            // 数学题用 pickBatch 一次铺开选项，不走单泡泡生成
            pickSpawn() { return null; },

            pickBatch() {
                const q = state.get('mathQuestion');
                if (!q || q.form && q.form !== 'choice') return null;
                if (!Array.isArray(q.choices)) return null;
                const screen = onScreenTexts();
                const missing = q.choices.filter(c => !screen.has(c.text));
                if (!missing.length) return null;
                return missing.map(c => ({
                    text: c.text,
                    pinyin: '',
                    _isMathChoice: true,
                    _isAnswer: mathGen.isCorrect(q, c),
                    _value: c.value,
                    _frac: c.frac,
                    _isMathFraction: !!c.frac,
                    _errorTag: c.errorTag || '',
                    _questionId: q && q.id
                }));
            },

            getDisplayText(item) { return (item && item.text) || ''; },
            shouldSkipEmoji(item) { return !!(item && item._isMathChoice !== undefined); },

            applyItemMetadata(el, item) {
                if (item && item._isMathChoice !== undefined) {
                    el.classList.add('math-choice');
                    el.dataset.isMathChoice = 'true';
                    el.dataset.isAnswer = item._isAnswer ? 'true' : 'false';
                    if (item._isMathFraction) el.classList.add('math-fraction-choice');
                }
            },

            handleClick(el, item, displayText) {
                // 过期选项（上一题残留）：不再参与判定，由 game 层静默忽略
                if (el && el.classList.contains('math-choice-expired')) return 'stale';
                const q = state.get('mathQuestion');
                if (!q) return null;
                // 双重保险：气泡自带的题目 id 与当前题不符也视为过期
                if (item && item._questionId && q.id && item._questionId !== q.id) return 'stale';
                const choice = {
                    text: displayText,
                    value: item && item._value,
                    frac: item && item._frac
                };
                return mathGen.isCorrect(q, choice) ? 'math-correct' : 'math-wrong';
            },

            handleMissed() { /* 选项飞走不扣分，pickBatch 会补回 */ }
        };

        if (modes && typeof modes.registerMode === 'function') modes.registerMode(MODE);

        // ================= 数学菜单 =================
        /**
         * 数学入口的内容卡：级数直接取「学数字」5 级的元信息，
         * 不另建一套级数；P2 起全部 5 级可玩。
         */
        function listTopics() {
            let src = [];
            try {
                src = mathGen.levels();
            } catch (e) { src = []; }
            const levels = src.slice(0, mathGen.MAX_LEVEL).map(lv => ({
                level: lv.level,
                name: lv.name || lv.anchor || `第${lv.level}级`,
                anchor: lv.anchor || '',
                count: lv.count || 0
            }));
            const out = [{
                id: 'zh-math',
                key: 'numbers',
                lang: 'math',
                name: '数学闯关',
                icon: '🧮',
                emoji: '🧮',
                type: 'math',
                playType: 'math',
                generator: 'math',
                totalLevels: levels.length,
                levels,
                mathLevels: levels,
                items: []
            }];
            let mulLevels = [];
            try {
                if (mathGen && typeof mathGen.mulLevels === 'function') mulLevels = mathGen.mulLevels();
            } catch (e) { mulLevels = []; }
            if (!mulLevels.length) {
                mulLevels = [
                    { level: 1, name: '初级', anchor: '1–5 口诀 · 语音报答案', count: 15 },
                    { level: 2, name: '中级', anchor: '1–7 口诀 · 不报答案', count: 28 },
                    { level: 3, name: '高级', anchor: '1–9 全表 · 不报答案', count: 45 }
                ];
            }
            // 舞台档位直接给"初/中/高"，随机档由 levels.optionsFor 自动追加
            out.push({
                id: 'zh-math-mul',
                key: 'numbers',
                lang: 'math',
                name: '九九乘法表',
                icon: '✖️',
                emoji: '✖️',
                type: 'math',
                playType: 'math',
                generator: 'math',
                mulTableMode: true,
                badge: '初 / 中 / 高 · 语音分级',
                totalLevels: mulLevels.length,
                levels: mulLevels,
                mathLevels: mulLevels,
                items: []
            });

            // 「学数字」移到数学菜单：沿用 zh/numbers 五档词库，作为普通 find 模式
            try {
                const numMeta = (window.DataLoader && typeof window.DataLoader.getTopicMeta === 'function')
                    ? window.DataLoader.getTopicMeta('zh', 'numbers')
                    : null;
                const numLevels = (numMeta && numMeta.totalLevels) || 5;
                out.push({
                    id: 'zh-numbers',
                    key: 'numbers',
                    lang: 'zh',
                    name: '学数字',
                    icon: '🐼',
                    emoji: '🎲',
                    type: 'find',
                    playType: 'find',
                    totalLevels: numLevels,
                    levels: Array.from({ length: numLevels }, (_, i) => ({
                        level: i + 1,
                        name: `第${i + 1}级`,
                        anchor: i === 0 ? '阿拉伯数字 0–9' : (i === 1 ? '一百以内的整数' : `第${i + 1}级`),
                        count: 0
                    })),
                    items: []
                });
            } catch (e) { /* 忽略元信息读取失败 */ }
            const daily = (typeof progress.getMathDaily === 'function')
                ? progress.getMathDaily(todayKey()) : null;
            out.push({
                id: 'zh-math-daily',
                key: 'numbers',
                lang: 'math',
                name: '每日挑战',
                icon: '📅',
                emoji: '📅',
                type: 'math',
                playType: 'math',
                generator: 'math',
                dailyMode: true,
                badge: (daily && daily.completed)
                    ? `今日最好 ${daily.bestPercent || 0}%`
                    : '今日新挑战',
                totalLevels: 1,
                levels: [{ level: 1, name: '今日挑战', anchor: '5 级混合', count: 15 }],
                mathLevels: [{ level: 1, name: '今日挑战', anchor: '5 级混合', count: 15 }],
                items: []
            });
            const reviewCount = (typeof progress.getMathReviewCount === 'function')
                ? progress.getMathReviewCount() : 0;
            if (reviewCount > 0) {
                out.push({
                    id: 'zh-math-review',
                    key: 'numbers',
                    lang: 'math',
                    name: '错题星球',
                    icon: '📚',
                    emoji: '📚',
                    type: 'math',
                    playType: 'math',
                    generator: 'math',
                    reviewMode: true,
                    badge: `${reviewCount} 道待复习`,
                    totalLevels: 1,
                    levels: [{ level: 1, name: '待复习', anchor: `${reviewCount} 道错题`, count: reviewCount }],
                    mathLevels: [{ level: 1, name: '待复习', anchor: `${reviewCount} 道错题`, count: reviewCount }],
                    items: []
                });
            }
            return out;
        }

        /** 段位：综合历史数学作答量与正确率，只升不降展示当前段位 */
        function getRankInfo() {
            const skills = (typeof progress.getMathSkills === 'function') ? progress.getMathSkills() : {};
            let seen = 0;
            let correct = 0;
            Object.keys(skills).forEach(k => {
                const r = skills[k] || {};
                seen += Number(r.seen) || 0;
                correct += Number(r.correct) || 0;
            });
            const accuracy = seen ? Math.round((correct / seen) * 100) : 0;
            let name = '数学新星';
            let icon = '⭐';
            if (seen >= 50 && accuracy >= 90) { name = '计算大师'; icon = '🏆'; }
            else if (seen >= 25 && accuracy >= 80) { name = '心算达人'; icon = '🥇'; }
            else if (seen >= 10 && accuracy >= 70) { name = '数学学徒'; icon = '🎖️'; }
            return { name, icon, seen, correct, accuracy };
        }

        // ================= 能量条 =================
        function ensureBar() {
            const gs = utils.$('game-screen') || document.body;
            let bar = utils.$('math-energy');
            if (!bar) {
                bar = document.createElement('div');
                bar.id = 'math-energy';
                gs.appendChild(bar);
            }
            bar.classList.remove('hidden');
            return bar;
        }

        function updateBar() {
            const bar = utils.$('math-energy');
            if (!bar) return;
            const energy = state.get('mathEnergy') || 0;
            const over = isOverdrive();
            bar.classList.toggle('overdrive', over);
            const dots = Array.from({ length: ENERGY_MAX }, (_, i) =>
                `<span class="me-dot${i < energy ? ' on' : ''}"></span>`).join('');
            bar.innerHTML = `<div class="me-label">⚡ 能量</div>`
                + `<div class="me-dots">${dots}</div>`
                + `<div class="me-state">${over ? '超能时刻！' : '连对 5 题触发'}</div>`;
        }

        function showToast(text, ms) {
            if (!text) return;
            const gs = utils.$('game-screen') || document.body;
            let el = utils.$('math-hint-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'math-hint-toast';
                gs.appendChild(el);
            }
            el.textContent = text;
            el.classList.add('show');
            if (_toastTimer) clearTimeout(_toastTimer);
            _toastTimer = setTimeout(() => {
                el.classList.remove('show');
                _toastTimer = null;
            }, ms || 1800);
        }

        function hideToast() {
            if (_toastTimer) { clearTimeout(_toastTimer); _toastTimer = null; }
            const el = utils.$('math-hint-toast');
            if (el) el.classList.remove('show');
        }

        function scheduleOverdriveEnd() {
            if (_overdriveTimer) clearTimeout(_overdriveTimer);
            _overdriveTimer = setTimeout(() => {
                _overdriveTimer = null;
                state.set('mathShield', false);
                updateBar();
            }, OVERDRIVE_MS + 60);
        }

        // ================= 数学实验室（算式拼图 / 分饼 / 天平）=================
        function removePanels() {
            ['math-lab', 'math-boss-badge'].forEach(id => {
                const el = utils.$(id);
                if (el && el.parentNode) el.parentNode.removeChild(el);
            });
        }

        function updateBossBadge(question) {
            if (!question || !question.boss) return;
            const gs = utils.$('game-screen');
            if (!gs) return;
            const el = document.createElement('div');
            el.id = 'math-boss-badge';
            el.textContent = '👾 BOSS';
            gs.appendChild(el);
        }

        /** 只做加减乘除的算式求值，供拼图判题；不执行任意脚本 */
        function evaluateTokens(values) {
            if (!Array.isArray(values) || values.length < 3 || values.length % 2 === 0) return NaN;
            const nums = [];
            const ops = [];
            for (let i = 0; i < values.length; i++) {
                if (i % 2 === 0) {
                    const n = Number(values[i]);
                    if (!Number.isFinite(n)) return NaN;
                    nums.push(n);
                } else {
                    const op = values[i];
                    if (!['+', '−', '×', '÷'].includes(op)) return NaN;
                    ops.push(op);
                }
            }
            for (let i = 0; i < ops.length;) {
                if (ops[i] === '×' || ops[i] === '÷') {
                    const b = nums[i + 1];
                    if (ops[i] === '÷' && b === 0) return NaN;
                    nums.splice(i, 2, ops[i] === '×' ? nums[i] * b : nums[i] / b);
                    ops.splice(i, 1);
                } else {
                    i++;
                }
            }
            let v = nums[0];
            for (let i = 0; i < ops.length; i++) {
                v = ops[i] === '+' ? v + nums[i + 1] : v - nums[i + 1];
            }
            return v;
        }

        function renderPuzzlePanel(question) {
            const gs = utils.$('game-screen');
            if (!gs) return;
            const panel = document.createElement('div');
            panel.id = 'math-lab';
            panel.className = 'math-lab math-puzzle';
            const tokens = Array.isArray(question.tokens) ? question.tokens.slice() : [];
            const selected = [];
            panel.innerHTML = `<div class="ml-head">🧩 算式拼图</div>`
                + `<div class="ml-sub">用上所有数字和符号，拼出 <b>${question.target}</b></div>`
                + `<div class="ml-expr" id="ml-expr">点下面的卡片开始</div>`
                + `<div class="ml-tokens"></div>`
                + `<div class="ml-actions"><button type="button" id="ml-clear">清空</button>`
                + `<button type="button" id="ml-submit">提交</button></div>`;
            const tokenHost = panel.querySelector('.ml-tokens');
            const exprEl = panel.querySelector('#ml-expr');
            const buttons = tokens.map((text, index) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ml-token';
                btn.dataset.index = String(index);
                btn.textContent = text;
                btn.addEventListener('click', () => {
                    const pos = selected.findIndex(s => s.index === index);
                    if (pos >= 0) selected.splice(pos, 1);
                    else selected.push({ index, text });
                    sync();
                });
                tokenHost.appendChild(btn);
                return btn;
            });
            function sync() {
                exprEl.textContent = selected.length
                    ? selected.map(s => s.text).join(' ')
                    : '点下面的卡片开始';
                exprEl.classList.toggle('filled', selected.length > 0);
                buttons.forEach((btn, i) => {
                    btn.classList.toggle('used', selected.some(s => s.index === i));
                });
            }
            function fail(tag) {
                panel.classList.remove('shake');
                void panel.offsetWidth;
                panel.classList.add('shake');
                const game = App.get('game');
                if (game && game.resolveMathTarget) game.resolveMathTarget(false, panel, tag);
            }
            function success() {
                const game = App.get('game');
                if (game && game.resolveMathTarget) {
                    panel.classList.add('solved');
                    game.resolveMathTarget(true, panel);
                }
            }
            panel.querySelector('#ml-clear').addEventListener('click', () => {
                selected.length = 0;
                sync();
            });
            panel.querySelector('#ml-submit').addEventListener('click', () => {
                if (selected.length !== tokens.length) {
                    fail('没有用完所有数字和符号');
                    return;
                }
                const value = evaluateTokens(selected.map(s => s.text));
                if (!Number.isFinite(value)) {
                    fail('算式不成立');
                    return;
                }
                if (Math.abs(value - Number(question.target)) < 1e-9) success();
                else fail('算式结果不等于目标');
            });
            gs.appendChild(panel);
            sync();
        }

        function fractionHTML(n, d) {
            return `<span class="math-frac"><span>${n}</span><span>${d}</span></span>`;
        }

        function sliceBarHTML(n, d, label) {
            const slices = Array.from({ length: d }, (_, i) =>
                `<span class="ml-slice${i < n ? ' on' : ''}"></span>`).join('');
            return `<div class="ml-bar-row">`
                + `<span class="ml-bar-label">${label}</span>`
                + `<div class="ml-slices" style="--slices:${d}">${slices}</div>`
                + `<span class="ml-bar-frac">${fractionHTML(n, d)}</span></div>`;
        }

        /** 分饼实验室：把分数题画成等分图形，再选答案 */
        function renderPizzaPanel(question) {
            const gs = utils.$('game-screen');
            if (!gs) return;
            const panel = document.createElement('div');
            panel.id = 'math-lab';
            panel.className = 'math-lab math-pizza';
            const bars = [
                sliceBarHTML(question.n1, question.d1, '第一块'),
                sliceBarHTML(question.n2, question.d2, '第二块')
            ];
            if (question.n3) bars.push(sliceBarHTML(question.n3, question.d3, '第三块'));
            const choices = (question.choices || []).map((c, i) => {
                const body = c.frac ? fractionHTML(c.frac[0], c.frac[1]) : String(c.text || '');
                return `<button type="button" class="ml-frac-btn" data-idx="${i}">${body}</button>`;
            }).join('');
            panel.innerHTML = `<div class="ml-head">🍕 分饼实验室</div>`
                + `<div class="ml-sub">看图算一算，选出正确的分数</div>`
                + `<div class="ml-bars">${bars.join('')}</div>`
                + `<div class="ml-frac-choices">${choices}</div>`;
            panel.querySelectorAll('.ml-frac-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.dataset.idx);
                    const choice = question.choices[idx];
                    const ok = mathGen.isCorrect(question, choice);
                    btn.classList.add(ok ? 'correct' : 'wrong');
                    const game = App.get('game');
                    if (game && game.resolveMathTarget) {
                        game.resolveMathTarget(ok, panel, choice && choice.errorTag);
                    }
                });
            });
            gs.appendChild(panel);
        }

        /** 天平实验室：左右两盘保持平衡，找回被盖住的数 */
        function renderBalancePanel(question) {
            const gs = utils.$('game-screen');
            if (!gs) return;
            const b = question.balance || {};
            const panel = document.createElement('div');
            panel.id = 'math-lab';
            panel.className = 'math-lab math-balance';
            const choices = (question.choices || []).map((c, i) =>
                `<button type="button" class="ml-num-btn" data-idx="${i}">${c.text}</button>`).join('');
            panel.innerHTML = `<div class="ml-head">⚖️ 天平实验室</div>`
                + `<div class="ml-sub">让两边保持平衡，找回被盖住的数</div>`
                + `<div class="ml-balance-scale">`
                + `<div class="ml-pan"><span class="ml-pan-value">${b.left || '?'}</span></div>`
                + `<div class="ml-beam">⚖️</div>`
                + `<div class="ml-pan"><span class="ml-pan-value">${b.right || '?'}</span></div>`
                + `</div>`
                + `<div class="ml-num-choices">${choices}</div>`;
            panel.querySelectorAll('.ml-num-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.dataset.idx);
                    const choice = question.choices[idx];
                    const ok = mathGen.isCorrect(question, choice);
                    btn.classList.add(ok ? 'correct' : 'wrong');
                    panel.classList.toggle('balanced', ok);
                    const game = App.get('game');
                    if (game && game.resolveMathTarget) {
                        game.resolveMathTarget(ok, panel, choice && choice.errorTag);
                    }
                });
            });
            gs.appendChild(panel);
        }

        // ================= 会话生命周期 =================
        function startSession(topic) {
            state.set('mathSession', {
                startedAt: now(), correct: 0, wrong: 0, forgiven: 0, attempts: 0,
                skills: {}, errorTags: {}, wrongOnCurrent: 0, reviewAdded: 0
            });
            state.set('mathEnergy', 0);
            state.set('mathOverdriveUntil', 0);
            state.set('mathShield', false);
            state.set('mathQuestionStartedAt', now());
            removeReport();
            removePanels();
            hideToast();
            ensureBar();
            updateBar();
        }

        function onNewQuestion(question) {
            const s = ensureSession();
            s.wrongOnCurrent = 0;
            s.questionStartedAt = now();
            state.set('mathSession', s);
            state.set('mathQuestionStartedAt', now());
            removePanels();
            updateBossBadge(question);
            if (question && question.form === 'puzzle') renderPuzzlePanel(question);
            else if (question && question.form === 'pizza') renderPizzaPanel(question);
            else if (question && question.form === 'balance') renderBalancePanel(question);
            updateBar();
        }

        function elapsedSinceQuestion() {
            const start = state.get('mathQuestionStartedAt') || now();
            return Math.max(0, now() - start);
        }

        /** 答对：更新能量、技能统计、超能时刻金币翻倍 */
        function onCorrect(baseCoins) {
            const s = ensureSession();
            const q = state.get('mathQuestion');
            const skill = (q && q.skill) || 'add';
            const rec = s.skills[skill] || { seen: 0, correct: 0 };
            rec.seen += 1;
            rec.correct += 1;
            s.skills[skill] = rec;
            s.correct += 1;
            s.attempts += 1;

            const topic = state.get('currentTopic');
            if (q && q.review && topic && topic.reviewMode) {
                progress.resolveMathReview(q.reviewKey || q.key || q.id, true);
            }

            const wasOverdrive = isOverdrive();
            progress.recordMathAnswer(q, true, '', elapsedSinceQuestion());
            if (wasOverdrive && baseCoins > 0) {
                state.addCoins(baseCoins);
            }
            // Boss 额外奖励，强化“每局有高潮”的节奏
            const bossBonus = (q && q.boss) ? 5 : 0;
            if (bossBonus) state.addCoins(bossBonus);

            let energy = (state.get('mathEnergy') || 0) + 1;
            let msg = q ? `✅ ${q.explain}` : '✅ 答对了';
            if (q && q.boss) msg = `👾 Boss 击破！+${bossBonus} 金币 · ${q.explain}`;
            if (energy >= ENERGY_MAX) {
                state.set('mathEnergy', 0);
                state.set('mathOverdriveUntil', now() + OVERDRIVE_MS);
                state.set('mathShield', true);
                audio.playSound('levelUp');
                msg = '⚡ 超能时刻！金币翻倍，错误抵消 1 次';
                scheduleOverdriveEnd();
            } else {
                state.set('mathEnergy', energy);
            }
            state.set('mathSession', s);
            showToast(msg, 1500);
            updateBar();
        }

        /**
         * 答错：记录错因与错题；超能护盾可抵消一次扣分。
         * @returns {{shielded:boolean}}
         */
        function onWrong(question, item) {
            const s = ensureSession();
            const tag = (item && (item._errorTag || item.errorTag)) || '计算错';
            const skill = (question && question.skill) || 'add';
            const rec = s.skills[skill] || { seen: 0, correct: 0 };
            rec.seen += 1;
            s.skills[skill] = rec;
            s.attempts += 1;
            s.errorTags[tag] = (s.errorTags[tag] || 0) + 1;

            const shielded = !!(state.get('mathShield') && isOverdrive());
            if (shielded) {
                state.set('mathShield', false);
                s.forgiven += 1;
                showToast('🛡️ 护盾抵消了这次错误', 1800);
            } else {
                s.wrong += 1;
                s.wrongOnCurrent = (s.wrongOnCurrent || 0) + 1;
                progress.addMathReview(question, tag, REVIEW_INTERVAL_MS);
                s.reviewAdded = (s.reviewAdded || 0) + 1;
                if (s.wrongOnCurrent >= 2) {
                    showToast(`✅ ${question ? question.explain : ''}`, 2600);
                } else {
                    showToast(`💡 ${(question && question.hint) || '再想一想'}`, 2200);
                }
            }
            progress.recordMathAnswer(question, false, tag, elapsedSinceQuestion());
            state.set('mathSession', s);
            updateBar();
            return { shielded };
        }

        // ================= 学习报告 =================
        function fmtDuration(ms) {
            const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
            const m = Math.floor(total / 60);
            const s = total % 60;
            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }

        function removeReport() {
            const el = utils.$('math-report');
            if (el && el.parentNode) el.parentNode.removeChild(el);
        }

        function renderReport(result) {
            const s = getSession();
            if (!s) return;
            const host = document.querySelector('#end-screen .end-content');
            if (!host) return;
            removeReport();

            const acc = (result && result.percent != null) ? result.percent : 0;
            const done = (result && result.done != null) ? result.done : s.correct;
            const total = (result && result.total != null) ? result.total : (s.correct + s.wrong);
            const rows = Object.keys(s.skills || {}).map(key => {
                const r = s.skills[key] || { seen: 0, correct: 0 };
                const pct = r.seen ? Math.round((r.correct / r.seen) * 100) : 0;
                const name = SKILL_NAMES[key] || key;
                return `<div class="mr-row"><span>${name}</span>`
                    + `<div class="mr-bar"><i style="width:${pct}%"></i></div>`
                    + `<b>${r.correct}/${r.seen}</b></div>`;
            }).join('');
            const tags = Object.keys(s.errorTags || {})
                .sort((a, b) => (s.errorTags[b] || 0) - (s.errorTags[a] || 0))
                .slice(0, 3)
                .map(t => `${t} ×${s.errorTags[t]}`)
                .join('、') || '无';
            const reviewTotal = (typeof progress.getMathReviewCount === 'function')
                ? progress.getMathReviewCount() : 0;
            const rank = getRankInfo();

            const el = document.createElement('div');
            el.id = 'math-report';
            el.innerHTML = `<h3>🧮 本局学习报告</h3>`
                + `<div class="mr-top">正确率 ${acc}% · 答对 ${done}/${total} · 用时 ${fmtDuration((s.endedAt || now()) - s.startedAt)}</div>`
                + `<div class="mr-skills">${rows || '<div class="mr-empty">本局暂无技能数据</div>'}</div>`
                + `<div class="mr-error">主要错因：${tags}</div>`
                + `<div class="mr-review">📚 本局 ${s.reviewAdded || 0} 道错题已加入错题星球（共 ${reviewTotal} 道）</div>`
                + `<div class="mr-rank">${rank.icon} 当前段位：${rank.name} · 已答 ${rank.seen} 题 · 正确率 ${rank.accuracy}%</div>`;

            const stars = utils.$('end-stars');
            if (stars && stars.parentNode) stars.parentNode.insertBefore(el, stars.nextSibling);
            else {
                const stats = host.querySelector('.end-stats');
                host.insertBefore(el, stats || null);
            }
        }

        function endSession(result) {
            const s = getSession();
            if (!s) return;
            s.endedAt = now();
            s.durationMs = Math.max(0, s.endedAt - s.startedAt);
            state.set('mathSession', s);
            const topic = state.get('currentTopic');
            if (topic && topic.dailyMode && typeof progress.recordMathDailyResult === 'function') {
                progress.recordMathDailyResult(todayKey(), result || {});
            }
            if (_overdriveTimer) { clearTimeout(_overdriveTimer); _overdriveTimer = null; }
            hideToast();
            removePanels();
            const bar = utils.$('math-energy');
            if (bar) bar.classList.add('hidden');
            renderReport(result);
        }

        function teardown() {
            if (_overdriveTimer) { clearTimeout(_overdriveTimer); _overdriveTimer = null; }
            hideToast();
            removePanels();
            const bar = utils.$('math-energy');
            if (bar) bar.classList.add('hidden');
            removeReport();
        }

        exports.expireOldChoices = expireOldChoices;
        exports.isMathTopic = isMathTopic;
        exports.listTopics = listTopics;
        exports.getRankInfo = getRankInfo;
        exports.todayKey = todayKey;
        exports.startSession = startSession;
        exports.onNewQuestion = onNewQuestion;
        exports.onCorrect = onCorrect;
        exports.onWrong = onWrong;
        exports.endSession = endSession;
        exports.teardown = teardown;
        exports.isOverdrive = isOverdrive;
        exports.updateBar = updateBar;
        exports.MODE = MODE;
    });
})();
