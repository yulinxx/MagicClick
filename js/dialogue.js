// ====== dialogue.js — 英语「小剧场对话」玩法内核 v2（完全重做） ======
// 定位：面向小朋友的连续口语对话。孩子扮演「小兔」，帮它接小熊说的话。
// 一幕场景有 1~5 轮 A/B 来回（数据里 L1→L11 逐级变长），已完成的回合会
// 留在「对话舞台」上，当前小熊的话高亮放大，点候选回应推进下一轮。
// 设计要点：
//   - 角色化：A=小熊🐻（问），B=小兔🐰（孩子代答），不再出现冷冰冰的 A/B 代号；
//   - 连续对话：transcript 逐轮累积，可滚动，长关卡也能一眼看到前因后果；
//   - 干扰项：只从「同级别」题库取材，优先非通用句，避免跨级别生词和双答案；
//   - 中文脚手架：低年级显示中文释义，高年级弱化显示，鼓励先听英文再选；
//   - 友好纠错：答错只让该项抖动变灰，可继续选，不打断对话节奏。
// 对外契约（game / modes / staticLayout / 回归测试依赖，勿删）：
//   renderInto(layer,target,topic) · speakCurrent() · currentPromptText()
//   currentReplyText() · getStep()/getStepTotal() · getMode()/detect/reset
//   mode.init(target,topic) → resetScene；末尾反向注册 registerDialogueResolver。

(function () {
    'use strict';

    App.register('dialogue', function (exports, App) {
        const state = App.get('state');
        const utils = App.get('utils');

        let _scene = null;
        let _topic = null;
        let _step = 0;
        let _busy = false;
        let _layer = null;
        let _wrongTexts = new Set();
        // 当前渲染态：finishing=true 表示本幕已走完、正在等换幕；picked 是刚选对的句子。
        // 持久化它，横竖屏切换 / resize 触发 renderInto 时能无损还原，不会闪空白。
        let _roundMeta = {};

        // 节奏：答对/换幕后留足时间给孩子看刚完成的对话，再进入下一句。
        const PAUSE_AFTER_CORRECT = 1200;  // 选对到推进下一轮的停顿（含朗读收尾）
        const PAUSE_BEFORE_NEXT_TURN = 700; // 进入下一轮后到开口读的缓冲
        const PAUSE_AFTER_SCENE = 1800;    // 整幕完成到换幕的停顿，让「完成啦」看清楚

        // ---------- 基础识别与数据读取 ----------

        /** 是否为对话主题（manifest / 种子 / 手动数据都可识别） */
        function isDialogueTopic(topic) {
            return !!topic && (
                topic.playType === 'dialogue' ||
                topic.playMode === 'dialogue' ||
                topic.type === 'dialogue'
            );
        }

        function turnsOf(scene) {
            return (scene && Array.isArray(scene.turns)) ? scene.turns : [];
        }

        function totalSteps(scene) {
            return Math.floor(turnsOf(scene).length / 2);
        }

        function norm(text) {
            return String(text == null ? '' : text).trim().toLowerCase().replace(/\s+/g, ' ');
        }

        function levelOf(scene) {
            return Number(scene && scene.level) || Number(_topic && _topic.level) || 1;
        }

        /** 本关选项数量：低年级 3 个，中年级 4 个，高年级 5 个 */
        function optionTotalFor(scene) {
            const lv = levelOf(scene);
            if (lv <= 2) return 3;
            if (lv <= 6) return 4;
            return 5;
        }

        /** 是否显示中文脚手架：家长可在设置里整体关闭；开启时低年级全显、中高年级弱化 */
        function chineseLevel(scene) {
            const st = App.get('state');
            if (st && st.get('showDialogueZh') === false) return 'none';
            const lv = levelOf(scene);
            if (lv <= 2) return 'full';
            return 'soft';
        }

        function currentPromptTurn() {
            return turnsOf(_scene)[_step * 2] || null;
        }

        function currentReplyTurn() {
            return turnsOf(_scene)[_step * 2 + 1] || null;
        }

        function resetScene(target, topic) {
            _scene = target || null;
            _topic = topic || state.get('currentTopic') || null;
            _step = 0;
            _busy = false;
            _wrongTexts = new Set();
            _roundMeta = {};
            state.set('dialogueStep', 0);
            state.set('dialogueStepTotal', totalSteps(_scene));
        }

        function schedule(fn, ms) {
            const game = App.get('game');
            if (game && typeof game.runWhenActive === 'function') {
                game.runWhenActive(fn, ms);
            } else {
                setTimeout(fn, ms);
            }
        }

        // ---------- 干扰项生成 ----------

        /** 放在任何问句后都成立的短回应——优先排除，避免出现两个正确答案 */
        const GENERIC_REPLIES = new Set([
            'yes', 'no', 'ok', 'okay', 'sure', 'great', 'good', 'good idea',
            'thank you', 'thanks', 'thank you very much', 'you are welcome', "you're welcome",
            'yes, i do', "no, i don't", 'yes, i am', "no, i'm not",
            'yes, i can', "no, i can't", 'yes, i will', "no, i won't",
            'see you', 'see you tomorrow', 'goodbye', 'bye', 'good night',
            'here you are', "that's all right", 'all right', 'no problem'
        ]);

        function isGenericReply(text) {
            const key = norm(text).replace(/[.!?。！？]+$/g, '');
            return GENERIC_REPLIES.has(key);
        }

        /** 收集某级别（level 为空则全部）里所有 B 的回应 */
        function allBReplies(topic, level) {
            const out = [];
            const seen = new Set();
            ((topic && topic.items) || []).forEach(scene => {
                if (level != null && Number(scene && scene.level) !== Number(level)) return;
                turnsOf(scene).forEach(turn => {
                    if (!turn || turn.speaker !== 'B') return;
                    const key = norm(turn.text);
                    if (!key || seen.has(key)) return;
                    seen.add(key);
                    out.push({ text: turn.text, zh: turn.zh || '' });
                });
            });
            return out;
        }

        /**
         * 生成本题选项。
         * 正确项 = 本轮 B 的原句；干扰项 = 同级别其它场景的 B 回应。
         * 过滤掉本场景所有句子、通用短句、中文重复项，保证唯一可判。
         */
        function buildOptions(scene, topic) {
            const turns = turnsOf(scene);
            const correct = turns[_step * 2 + 1];
            if (!correct) return [];

            const correctKey = norm(correct.text);
            const correctLen = String(correct.text).length;
            const inScene = new Set(turns.map(t => norm(t.text)));
            const inSceneZh = new Set(turns.map(t => norm(t.zh)).filter(Boolean));

            const lv = levelOf(scene);
            let pool = allBReplies(topic, lv);
            // 同级别候选不足时，放宽到全校区；仍排除通用短句干扰
            if (pool.length < optionTotalFor(scene) + 2) pool = allBReplies(topic, null);

            const filtered = pool.filter(item => {
                const key = norm(item.text);
                if (!key || key === correctKey || inScene.has(key)) return false;
                if (item.zh && inSceneZh.has(norm(item.zh))) return false;
                return true;
            });

            const specific = filtered.filter(item =>
                !isGenericReply(item.text) &&
                Math.abs(String(item.text).length - correctLen) <= Math.max(10, correctLen)
            );
            const generic = filtered.filter(item => isGenericReply(item.text));
            const rest = filtered.filter(item =>
                !isGenericReply(item.text) &&
                Math.abs(String(item.text).length - correctLen) > Math.max(10, correctLen)
            );

            utils.shuffle(specific);
            utils.shuffle(generic);
            utils.shuffle(rest);
            // 具体语义句优先，其次长度接近的，最后才用通用短句兜底
            const ordered = specific.concat(rest, generic);

            const want = Math.max(1, optionTotalFor(scene));
            const picked = ordered.slice(0, Math.max(0, want - 1));
            const options = picked.map(item => ({ text: item.text, zh: item.zh, correct: false }));
            options.push({ text: correct.text, zh: correct.zh || '', correct: true });
            utils.shuffle(options);
            return options;
        }

        // ---------- DOM 小工具 ----------

        function makeEl(tag, className, text) {
            const el = document.createElement(tag);
            if (className) el.className = className;
            if (text != null) el.textContent = text;
            return el;
        }

        function speakText(text) {
            const t = String(text || '').trim();
            if (!t) return;
            const audio = App.get('audio');
            if (audio && typeof audio.speak === 'function') {
                audio.speak(t, 'en-US', { kind: 'sentence' });
            }
        }

        /** 单条对话气泡：speaker='a' 小熊 / 'b' 小兔（孩子） */
        function renderBubble(turn, options) {
            const opts = options || {};
            const speaker = String(turn.speaker || '').toLowerCase() === 'b' ? 'b' : 'a';
            const row = makeEl('div', 'talk-turn talk-turn--' + speaker);

            const avatar = makeEl('span', 'talk-avatar', speaker === 'a' ? '🐻' : '🐰');
            avatar.setAttribute('aria-hidden', 'true');

            const bubble = makeEl('div', 'talk-bubble');
            if (opts.current) bubble.classList.add('talk-bubble--current');
            if (opts.win) bubble.classList.add('talk-bubble--win');

            const who = makeEl('div', 'talk-who', speaker === 'a' ? '小熊说' : '小兔说');
            bubble.appendChild(who);
            bubble.appendChild(makeEl('div', 'talk-en', turn.text));
            if (turn.zh && opts.zh !== false) {
                bubble.appendChild(makeEl('div', 'talk-zh', turn.zh));
            }
            if (opts.current) {
                bubble.appendChild(makeEl('div', 'talk-hint', '点一下 · 再听一遍'));
            }

            if (opts.current) {
                const btn = makeEl('button', 'talk-current-btn');
                btn.type = 'button';
                btn.setAttribute('aria-label', '重听小熊的话：' + turn.text);
                btn.appendChild(avatar);
                btn.appendChild(bubble);
                btn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    exports.speakCurrent();
                });
                row.appendChild(btn);
            } else {
                row.appendChild(avatar);
                row.appendChild(bubble);
            }
            return row;
        }

        /** 一张候选回应卡：整卡可点选，右侧独立🔊试听 */
        function renderOption(option) {
            const row = makeEl('div', 'talk-option-row');

            const btn = makeEl('button', 'talk-option');
            btn.type = 'button';
            btn.dataset.correct = option.correct ? '1' : '0';
            btn.setAttribute('aria-label', '选择回应：' + option.text);

            const avatar = makeEl('span', 'talk-option-avatar', '🐰');
            avatar.setAttribute('aria-hidden', 'true');
            const body = makeEl('span', 'talk-option-body');
            body.appendChild(makeEl('span', 'talk-option-en', option.text));
            if (option.zh) body.appendChild(makeEl('span', 'talk-option-zh', option.zh));
            btn.appendChild(avatar);
            btn.appendChild(body);

            const listen = makeEl('button', 'talk-option-listen', '🔊');
            listen.type = 'button';
            listen.title = '听这句';
            listen.setAttribute('aria-label', '听这句：' + option.text);
            listen.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (listen.disabled) return;
                speakText(option.text);
            });

            btn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                onPick(option, btn, row);
            });

            row.appendChild(btn);
            row.appendChild(listen);
            return row;
        }

        // ---------- 答题交互 ----------

        function lockAllOptions(panel) {
            if (!panel) return;
            panel.querySelectorAll('.talk-option, .talk-option-listen').forEach(el => {
                el.disabled = true;
                el.setAttribute('aria-disabled', 'true');
            });
        }

        function onPick(option, btn, row) {
            if (_busy || btn.disabled) return;
            if (!state.get('gameActive') || state.get('paused')) return;
            const scene = _scene;

            if (!option.correct) {
                const key = norm(option.text);
                if (_wrongTexts.has(key)) return;
                _wrongTexts.add(key);
                btn.classList.add('is-wrong');
                row.classList.add('is-wrong');
                btn.disabled = true;
                btn.setAttribute('aria-disabled', 'true');
                App.get('game')?.noteWrongClick?.();
                const utilsGame = App.get('utilsGame');
                if (utilsGame) utilsGame.awardWrong();
                App.get('effects')?.showFail?.(btn);
                App.get('audio')?.playSound?.('fail');
                return;
            }

            // 选对：锁定、庆祝、朗读，短暂停顿后推进
            _busy = true;
            btn.classList.add('is-correct');
            row.classList.add('is-correct');
            const panel = btn.closest('.talk-panel');
            lockAllOptions(panel);
            const utilsGame = App.get('utilsGame');
            if (utilsGame) utilsGame.awardCorrect(state.get('streak'));
            App.get('effects')?.celebrateHit?.(btn);
            App.get('audio')?.playSound?.('success');
            speakText(option.text);

            schedule(() => advance(scene, option), PAUSE_AFTER_CORRECT);
        }

        /** 进入下一轮；整幕结束则交给 game 换幕 */
        function advance(scene, picked) {
            _step += 1;
            state.set('dialogueStep', _step);
            const reachedTarget = state.get('correctOnce') >= (Number(state.get('targetTotal')) || 20);
            const sceneDone = _step >= totalSteps(scene);

            if (reachedTarget || sceneDone) {
                App.get('game')?.lockCurrentTarget?.();
                repaint({ finished: true, picked });
                schedule(() => {
                    _busy = false;
                    App.get('game')?.pickNewTarget?.();
                }, PAUSE_AFTER_SCENE);
                return;
            }

            repaint({ picked });
            _busy = false;
            schedule(() => {
                exports.speakCurrent();
            }, PAUSE_BEFORE_NEXT_TURN);
        }

        /** 用当前 _step 重建整块面板：transcript 累积、当前句高亮、选项刷新 */
        function repaint(meta) {
            _roundMeta = meta || {};
            if (!_layer) return;
            _layer.innerHTML = '';
            renderPanel(_layer, _scene, _topic, _roundMeta);
        }

        // ---------- 渲染主流程 ----------

        function renderPanel(layer, scene, topic, meta) {
            const turns = turnsOf(scene);
            const stepTotal = totalSteps(scene);
            const prompt = currentPromptTurn();
            const finished = !!meta.finished;
            const zhMode = chineseLevel(scene);

            const panel = makeEl('div', 'talk-panel');
            panel.dataset.sceneId = scene.id || '';
            panel.dataset.step = String(_step);
            panel.dataset.chinese = zhMode;

            // ---- 顶部横幅：场景 + 进度 + 重听 ----
            const head = makeEl('div', 'talk-head');
            const sceneMeta = makeEl('div', 'talk-scene');
            const icon = makeEl('span', 'talk-scene-icon', scene.emoji || '💬');
            icon.setAttribute('aria-hidden', 'true');
            const sceneText = makeEl('div', 'talk-scene-text');
            sceneText.appendChild(makeEl('div', 'talk-scene-kicker', '英语小剧场 · 第 ' + scene.level + ' 级'));
            sceneText.appendChild(makeEl('div', 'talk-scene-title', scene.scene || scene.text || '英语对话'));
            sceneMeta.appendChild(icon);
            sceneMeta.appendChild(sceneText);

            const tools = makeEl('div', 'talk-tools');
            const progress = makeEl('div', 'talk-progress');
            progress.setAttribute('aria-label', '第 ' + (_step + 1) + ' 轮，共 ' + stepTotal + ' 轮');
            for (let i = 0; i < stepTotal; i++) {
                const dot = makeEl('span', 'talk-progress-dot');
                if (i < _step) dot.classList.add('is-done');
                if (i === _step && !finished) dot.classList.add('is-current');
                progress.appendChild(dot);
            }
            progress.appendChild(makeEl('span', 'talk-progress-num', (_step + 1) + '/' + stepTotal));

            const replay = makeEl('button', 'talk-replay', '🔊 再听');
            replay.type = 'button';
            replay.setAttribute('aria-label', '再听一遍小熊说的话');
            replay.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                exports.speakCurrent();
            });
            tools.appendChild(progress);
            tools.appendChild(replay);
            head.appendChild(sceneMeta);
            head.appendChild(tools);

            // ---- 对话舞台：已完成的回合逐条累积 ----
            const transcript = makeEl('div', 'talk-transcript');
            transcript.appendChild(makeEl('div', 'talk-stage-badge', '🎬 跟着小熊学对话'));

            const doneRounds = finished ? _step : _step;
            for (let i = 0; i < doneRounds; i++) {
                const aTurn = turns[i * 2];
                const bTurn = turns[i * 2 + 1];
                if (aTurn) transcript.appendChild(renderBubble(aTurn, { zh: zhMode !== 'none' }));
                if (bTurn) {
                    // 刚选对的那一轮，用孩子选中的句子展示，并加胜利态
                    const isLast = (i === _step - 1) && !!meta.picked;
                    const shown = isLast ? { speaker: 'B', text: meta.picked.text, zh: meta.picked.zh || bTurn.zh } : bTurn;
                    transcript.appendChild(renderBubble(shown, { zh: zhMode !== 'none', win: isLast }));
                }
            }

            if (finished) {
                const end = makeEl('div', 'talk-finish');
                end.appendChild(makeEl('span', 'talk-finish-star', '🎉'));
                end.appendChild(makeEl('span', 'talk-finish-text', '这一幕对话完成啦！'));
                transcript.appendChild(end);
            } else if (prompt) {
                transcript.appendChild(renderBubble(prompt, { current: true, zh: zhMode !== 'none' }));
                transcript.appendChild(makeEl('div', 'talk-waiting', '轮到你啦，帮小兔接一句 👇'));
            }

            // ---- 回应卡片区 ----
            const replies = makeEl('div', 'talk-replies');
            if (!finished) {
                replies.appendChild(makeEl('div', 'talk-replies-label', '帮小兔选一句合适的回应'));
                const list = makeEl('div', 'talk-options');
                const options = buildOptions(scene, topic);
                options.forEach(option => list.appendChild(renderOption(option)));
                replies.appendChild(list);
            }

            panel.appendChild(head);
            panel.appendChild(transcript);
            panel.appendChild(replies);
            layer.appendChild(panel);

            requestAnimationFrame(() => {
                transcript.scrollTop = transcript.scrollHeight;
            });
        }

        exports.renderInto = function (layer, target, topic) {
            if (!layer) return;
            _layer = layer;
            if (_scene !== target) resetScene(target, topic);
            else if (topic) _topic = topic;

            const scene = _scene;
            const finishing = !!_roundMeta.finished;
            // 数据不完整判空：本幕已走完（finishing）时不再要求有当前 prompt。
            if (!scene || totalSteps(scene) <= 0 || (!finishing && (!currentPromptTurn() || !currentReplyTurn()))) {
                const empty = makeEl('div', 'talk-panel talk-panel--empty');
                empty.textContent = '这幕对话的数据还不完整。';
                layer.appendChild(empty);
                return;
            }
            // 任何时刻都按持久状态整块重建；_busy 只挡交互点击，不挡 resize 重建，
            // 否则横竖屏切换会留下空白面板。
            renderPanel(layer, scene, _topic, _roundMeta);
        };

        /** 朗读当前小熊的话（只读英文，不读中文，避免中英混读） */
        exports.speakCurrent = function () {
            const prompt = currentPromptTurn();
            if (!prompt || !prompt.text) return;
            const audio = App.get('audio');
            if (audio && typeof audio.speak === 'function') {
                audio.speak(prompt.text, 'en-US', { kind: 'sentence' });
            }
        };

        /** 设置项切换后立即重绘当前面板（如「对话显示中文」开关），不必等下一幕 */
        exports.repaintCurrent = function () {
            if (!_layer || !_scene) return;
            repaint(_roundMeta);
        };

        exports.currentPromptText = function () {
            const prompt = currentPromptTurn();
            return prompt ? String(prompt.text || '') : '';
        };

        exports.currentReplyText = function () {
            const reply = currentReplyTurn();
            return reply ? String(reply.text || '') : '';
        };

        exports.getStep = function () { return _step; };
        exports.getStepTotal = function () { return totalSteps(_scene); };

        // ================= 注册到 modes =================

        const mode = {
            id: 'dialogue',
            label: '小剧场对话',
            runner: 'static',
            presentation: { hint: '🗣️ 英语对话 · 选出最合适的回应' },
            speech: { strategy: 'dialogue' },
            detect: isDialogueTopic,
            init(target, topic) {
                resetScene(target, topic);
            },
            pickSpawn() { return null; },
            getDisplayText(item) { return (item && item.text) || ''; },
            shouldSkipEmoji() { return true; },
            applyItemMetadata() {},
            handleClick() {
                // 对话玩法自己处理选项点击，这里不参与飞行物判定
                return modes.verdict(modes.VERDICT.IGNORE);
            },
            handleMissed() {}
        };

        const modes = App.get('modes');
        if (modes && typeof modes.registerMode === 'function') modes.registerMode(mode);
        // 反向注册：modes.resolveMode 通过 _dialogueResolver 拿到 dialogue 的 mode 对象。
        if (modes && typeof modes.registerDialogueResolver === 'function') {
            modes.registerDialogueResolver(() => mode);
        }

        exports.getMode = function () { return mode; };
        exports.detect = isDialogueTopic;
        exports.reset = function () { resetScene(null, null); _layer = null; };
    });
})();
