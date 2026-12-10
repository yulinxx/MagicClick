// ====== dialogue.js — 英语「对话」玩法内核 ======
// 题型：屏幕显示 A 的一句话（英文 + 中文），从若干句候选里选出正确的 B 回应。
// 一幕场景可以有 1~5 组 A/B 来回：
//   - 答对后把这一组收入对话记录，继续下一组；
//   - 整幕完成（或达到本局题数）后交给 game.pickNewTarget 换下一幕。
// 不渲染拼音；所有英文句都配中文释义。

(function () {
    'use strict';

    App.register('dialogue', function (exports, App) {
        const state = App.get('state');
        const utils = App.get('utils');

        let _scene = null;
        let _topic = null;
        let _step = 0;
        let _busy = false;
        let _wrongTexts = new Set();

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

        /** 一些放在任何问句后都说得通的短回应，不作为干扰项，避免出现两个正确答案 */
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

        function allBReplies(topic) {
            const out = [];
            const seen = new Set();
            ((topic && topic.items) || []).forEach(scene => {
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

        /** 生成本题选项：正确 B + 同一关里其它场景的 B，尽量排除通用短句 */
        function buildOptions(scene, topic) {
            const current = turnsOf(scene)[_step * 2 + 1];
            if (!current) return [];
            const correctText = norm(current.text);
            const sceneKeys = new Set(turnsOf(scene).map(t => norm(t.text)));
            const candidates = allBReplies(topic).filter(item => {
                const key = norm(item.text);
                return key && key !== correctText && !sceneKeys.has(key);
            });
            const preferred = candidates.filter(item => !isGenericReply(item.text));
            const generic = candidates.filter(item => isGenericReply(item.text));
            utils.shuffle(preferred);
            utils.shuffle(generic);
            const pool = preferred.concat(generic);
            const want = Math.max(1, optionTotalFor(scene));
            const picked = pool.slice(0, Math.max(0, want - 1));
            const options = picked.map(item => ({ text: item.text, zh: item.zh, correct: false }));
            options.push({ text: current.text, zh: current.zh || '', correct: true });
            utils.shuffle(options);
            return options;
        }

        function resetScene(target, topic) {
            _scene = target || null;
            _topic = topic || state.get('currentTopic') || null;
            _step = 0;
            _busy = false;
            _wrongTexts = new Set();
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

        function currentPromptTurn() {
            return turnsOf(_scene)[_step * 2] || null;
        }

        function currentReplyTurn() {
            return turnsOf(_scene)[_step * 2 + 1] || null;
        }

        // ================= 渲染 =================

        function makeEl(tag, className, text) {
            const el = document.createElement(tag);
            if (className) el.className = className;
            if (text != null) el.textContent = text;
            return el;
        }

        function renderTurn(turn) {
            const row = makeEl('div', 'dialogue-turn dialogue-turn--' + String(turn.speaker).toLowerCase());
            const avatar = makeEl('span', 'dialogue-avatar', turn.speaker === 'A' ? '🗣️' : '💬');
            const bubble = makeEl('div', 'dialogue-bubble');
            const en = makeEl('div', 'dialogue-en', turn.text);
            const zh = makeEl('div', 'dialogue-zh', turn.zh || '');
            bubble.appendChild(en);
            if (turn.zh) bubble.appendChild(zh);
            row.appendChild(avatar);
            row.appendChild(bubble);
            return row;
        }

        function answerOption(option, scene) {
            const btn = makeEl('button', 'dialogue-option');
            btn.type = 'button';
            btn.dataset.correct = option.correct ? '1' : '0';
            btn.setAttribute('role', 'button');
            btn.setAttribute('aria-label', option.text);

            const badge = makeEl('span', 'dialogue-option-badge', 'B');
            const body = makeEl('span', 'dialogue-option-body');
            body.appendChild(makeEl('span', 'dialogue-option-en', option.text));
            if (option.zh) body.appendChild(makeEl('span', 'dialogue-option-zh', option.zh));
            btn.appendChild(badge);
            btn.appendChild(body);

            btn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (_busy || btn.disabled) return;
                if (!state.get('gameActive') || state.get('paused')) return;

                if (!option.correct) {
                    const key = norm(option.text);
                    if (_wrongTexts.has(key)) return;
                    _wrongTexts.add(key);
                    btn.classList.add('is-wrong');
                    btn.disabled = true;
                    btn.setAttribute('aria-disabled', 'true');
                    App.get('game')?.noteWrongClick?.();
                    const utilsGame = App.get('utilsGame');
                    if (utilsGame) utilsGame.awardWrong();
                    App.get('effects')?.showFail?.(btn);
                    App.get('audio')?.playSound?.('fail');
                    schedule(() => App.get('game')?.replayTarget?.(), 550);
                    return;
                }

                _busy = true;
                btn.classList.add('is-correct');
                panelLockAllOptions(btn.closest('.dialogue-panel'));
                const utilsGame = App.get('utilsGame');
                if (utilsGame) utilsGame.awardCorrect(state.get('streak'));
                App.get('effects')?.celebrateHit?.(btn);
                App.get('audio')?.playSound?.('success');

                _step += 1;
                state.set('dialogueStep', _step);
                const reachedTarget = state.get('correctOnce') >= (Number(state.get('targetTotal')) || 20);
                const sceneDone = _step >= totalSteps(scene);

                if (reachedTarget || sceneDone) {
                    App.get('game')?.lockCurrentTarget?.();
                    schedule(() => {
                        _busy = false;
                        App.get('game')?.pickNewTarget?.();
                    }, 900);
                    return;
                }

                schedule(() => {
                    _busy = false;
                    App.get('staticLayout')?.renderBatch?.();
                    schedule(() => App.get('game')?.replayTarget?.(), 220);
                }, 720);
            });

            return btn;
        }

        function panelLockAllOptions(panel) {
            if (!panel) return;
            panel.querySelectorAll('.dialogue-option').forEach(btn => {
                btn.disabled = true;
                btn.setAttribute('aria-disabled', 'true');
            });
        }

        exports.renderInto = function (layer, target, topic) {
            if (!layer) return;
            if (_scene !== target) resetScene(target, topic);
            else if (topic) _topic = topic;

            const scene = _scene;
            const turns = turnsOf(scene);
            const stepTotal = totalSteps(scene);
            const prompt = currentPromptTurn();
            const reply = currentReplyTurn();
            if (!scene || !prompt || !reply || stepTotal <= 0) {
                const empty = makeEl('div', 'dialogue-panel dialogue-panel--empty');
                empty.textContent = '这幕对话的数据还不完整。';
                layer.appendChild(empty);
                return;
            }

            const panel = makeEl('div', 'dialogue-panel');
            panel.dataset.sceneId = scene.id || '';
            panel.dataset.step = String(_step);

            // ---- 顶部：场景 + 进度 + 重听 ----
            const head = makeEl('div', 'dialogue-head');
            const title = makeEl('div', 'dialogue-title');
            title.appendChild(makeEl('span', 'dialogue-title-emoji', scene.emoji || '💬'));
            title.appendChild(makeEl('span', 'dialogue-title-text', scene.scene || scene.text || '英语对话'));
            const progress = makeEl('span', 'dialogue-progress', `第 ${_step + 1} / ${stepTotal} 轮`);
            const replay = makeEl('button', 'dialogue-replay', '🔊 听 A');
            replay.type = 'button';
            replay.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                exports.speakCurrent();
            });
            head.appendChild(title);
            head.appendChild(progress);
            head.appendChild(replay);

            // ---- 对话记录：当前 A 之前已经完成的来回 ----
            const history = makeEl('div', 'dialogue-history');
            if (_step > 0) {
                for (let i = 0; i < _step * 2; i++) {
                    const turn = turns[i];
                    if (turn) history.appendChild(renderTurn(turn));
                }
            } else {
                history.classList.add('dialogue-history--empty');
                history.textContent = '先听听 A 说什么，再选出合适的回应。';
            }

            // ---- 当前 A 的话 ----
            const promptCard = makeEl('div', 'dialogue-prompt');
            const promptHead = makeEl('div', 'dialogue-prompt-head');
            promptHead.appendChild(makeEl('span', 'dialogue-speaker', 'A'));
            promptHead.appendChild(makeEl('span', 'dialogue-prompt-label', '说：'));
            promptCard.appendChild(promptHead);
            promptCard.appendChild(makeEl('div', 'dialogue-prompt-en', prompt.text));
            if (prompt.zh) promptCard.appendChild(makeEl('div', 'dialogue-prompt-zh', prompt.zh));

            // ---- 选项 ----
            const optionsWrap = makeEl('div', 'dialogue-options');
            const optionsLabel = makeEl('div', 'dialogue-options-label', '选择 B 的回应：');
            optionsWrap.appendChild(optionsLabel);
            const list = makeEl('div', 'dialogue-option-list');
            buildOptions(scene, _topic).forEach(option => list.appendChild(answerOption(option, scene)));
            optionsWrap.appendChild(list);

            panel.appendChild(head);
            panel.appendChild(history);
            panel.appendChild(promptCard);
            panel.appendChild(optionsWrap);
            layer.appendChild(panel);

            // 对话记录始终显示最新一行；A 较长时也能直接看到
            requestAnimationFrame(() => {
                if (history && history.scrollHeight) history.scrollTop = history.scrollHeight;
            });
        };

        /** 朗读当前 A 的话（不读中文，避免中英混读） */
        exports.speakCurrent = function () {
            const prompt = currentPromptTurn();
            if (!prompt || !prompt.text) return;
            const audio = App.get('audio');
            if (audio && typeof audio.speak === 'function') {
                audio.speak(prompt.text, 'en-US', { kind: 'sentence' });
            }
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
            label: '对话选择',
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
        // 反向注册：modes.resolveMode 不再主动 App.get('dialogue')，
        // 改成通过 _dialogueResolver 回调拿到 dialogue 的 mode 对象。
        if (modes && typeof modes.registerDialogueResolver === 'function') {
            modes.registerDialogueResolver(() => mode);
        }

        exports.getMode = function () { return mode; };
        exports.detect = isDialogueTopic;
        exports.reset = function () { resetScene(null, null); };
    });
})();
