// ====== utils-game.js — 游戏共享工具（v2.7 重构）======
// 统一负责：计分 / 金币 / 目标进度 UI / 拼一拼槽位 / 答对答错处理
// 所有模式共用，避免 modes.js 与 game.js 重复实现

(function () {
    'use strict';

    App.register('utilsGame', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const effects = App.get('effects');
        const audio = App.get('audio');
        const config = App.get('config');
        const events = App.get('events');

        function lang() {
            return state.get('language') === 'en' ? 'en-US' : 'zh-CN';
        }

        /** 计算答对获得的金币（连击加成） */
        exports.calcCorrectCoins = function (streak) {
            return 2 + Math.floor(streak / 3);
        };

        /** 答对一次：加分 + 连击 + 金币 */
        exports.awardCorrect = function (streak) {
            const coins = exports.calcCorrectCoins(streak);
            state.set('correctOnce', state.get('correctOnce') + 1);
            const newStreak = streak + 1;
            state.set('streak', newStreak);
            if (newStreak > state.get('maxStreak')) {
                state.set('maxStreak', newStreak);
            }
            state.addCoins(coins);

            // ===== 🎉 童趣物理层钩子 =====
            effects.bounceCoin();        // 金币胶囊弹跳
            effects.popScore();          // 分数胶囊跳动

            // ===== 连击里程碑 =====
            // 只在到达新里程碑时触发（1-based streak）；
            // 5 / 10 / 每 10 档（20 / 30 / 40 …）分别有不同强度
            if (newStreak === 5) {
                effects.comboFlash(5);
                effects.milestoneText('5连击 好棒！', 5);
            } else if (newStreak === 10) {
                effects.comboFlash(10);
                effects.milestoneText('10连击 超厉害！', 10);
            } else if (newStreak >= 20 && newStreak % 10 === 0) {
                effects.comboFlash('super');
                effects.milestoneText(`${newStreak}连击 超神！`, 'super');
            }
            // ===== 童趣物理层钩子结束 =====

            // 连击奖励音效（连击 ≥3）
            if (newStreak >= 3) {
                audio.playSound('combo');
            }
            // 分数 / 进度条即时刷新（单个字答对也要走这里，不能等下一题）
            try { App.get('ui')?.updateGameDisplay?.(); } catch (e) {}
            return { coins, correctOnce: state.get('correctOnce'), streak: newStreak };
        };

        /** 答错一次：重置连击 + 记录失误（不扣分、不归零进度） */
        exports.awardWrong = function () {
            state.set('wrongAttempts', state.get('wrongAttempts') + 1);
            state.set('streak', 0);
            // 记录易错词（错词本），便于复习
            try {
                const t = state.get('currentTarget');
                const text = t && (t.text || (t.left && t.right ? `${t.left} ${t.right}` : ''));
                if (text) App.get('progress')?.addEasyWord?.(text);
            } catch (e) {}
        };

        /** 动态拼句常显题面：放在实测槽位面板下方，避免长句换行后互相遮挡 */
        exports.positionBuildHint = function () {
            const td = utils.$('target-display');
            const panel = utils.$('phrase-slot-panel');
            if (!td) return;
            if (state.get('currentMode') !== 'build' || !state.get('showHintAlways') || !panel) {
                td.style.top = '';
                td.style.removeProperty('--build-hint-top');
                return;
            }
            const stage = utils.$('stage') || document.body;
            const stageRect = stage.getBoundingClientRect();
            const panelRect = panel.getBoundingClientRect();
            if (panelRect.height > 0) {
                const top = Math.max(56, Math.round(panelRect.bottom - stageRect.top + 8)) + 'px';
                // 皮肤（style-fairytale.css）用 !important 固定题面 top，
                // 普通 inline top 会被压掉；通过自定义属性让皮肤也采用实测位置。
                td.style.setProperty('--build-hint-top', top);
                td.style.top = top;
            }
            // 题面可能因英文长句换行而变高；位置确定后立刻把已在场的卡片移出新增的遮挡区。
            App.get('spawn')?.reflowVisible?.();
        };

        /** 更新顶部目标进度（⭐ 已完成 / 本局目标数） */
        exports.updateGameDisplay = function () {
            const total = state.get('targetTotal') || config.TARGET_TOTAL;
            const doneEl = utils.$('game-score');
            const totalEl = utils.$('game-total');
            if (doneEl) doneEl.textContent = state.get('correctOnce');
            if (totalEl) totalEl.textContent = total;
        };

        /**
         * 拼一拼槽位面板（v2.7）
         * - 已完成：绿色「字 + 拼音」
         * - 当前：黄色高亮「字 + 拼音」
         * - 未到：白色「字 + 拼音」
         * 所有汉字都带拼音（符合全局显示规范）
         */
        exports.updateBuildHints = function () {
            if (state.get('currentMode') !== 'build') {
                utils.$('phrase-slot-panel')?.remove();
                utils.$('game-screen')?.classList.remove('phrase-mode');
                return;
            }
            const gs = utils.$('game-screen');
            gs?.classList.add('phrase-mode');
            gs?.classList.toggle('order-hint-visible', !!state.get('showHintAlways'));
            let panel = utils.$('phrase-slot-panel');
            if (!panel) {
                panel = document.createElement('div');
                panel.id = 'phrase-slot-panel';
                utils.$('game-screen').appendChild(panel);
            }
            const chars = state.get('phraseChars') || [];
            const pinyins = state.get('phrasePinyins') || [];
            const next = state.get('phraseNextIdx') || 0;
            const render = App.get('render');
            const esc = render && render.esc ? render.esc : (value => String(value == null ? '' : value));
            const pinyinOn = render && render.pinyinEnabled ? render.pinyinEnabled() : state.get('showPinyin') !== false;

            const english = state.get('language') === 'en';
            panel.classList.toggle('phrase-panel-en', english);

            // ======== 原词 / 拼音：唯一一套题面提示；与 `.target-display` 互斥 ========
            let source = panel.querySelector('.phrase-source-hint');
            if (!source) {
                source = document.createElement('div');
                source.className = 'phrase-source-hint';
                const sourceText = document.createElement('span');
                sourceText.className = 'phrase-source-text';
                const sourcePinyin = document.createElement('span');
                sourcePinyin.className = 'phrase-source-pinyin';
                source.appendChild(sourceText);
                source.appendChild(sourcePinyin);
                panel.insertBefore(source, panel.firstChild);
            }
            const currentTarget = state.get('currentTarget') || {};
            const modes = App.get('modes');
            let sourceText = '';
            if (modes && typeof modes.displayTextFor === 'function') {
                try { sourceText = modes.displayTextFor(currentTarget) || ''; } catch (e) {}
            }
            if (!sourceText) sourceText = currentTarget.text || chars.join(english ? ' ' : '');
            source.querySelector('.phrase-source-text').textContent = String(sourceText || '');
            const sourcePinyinEl = source.querySelector('.phrase-source-pinyin');
            sourcePinyinEl.textContent = pinyinOn
                ? String(currentTarget.pinyin || pinyins.join(english ? ' ' : ' ') || '')
                : '';
            sourcePinyinEl.style.display = sourcePinyinEl.textContent ? '' : 'none';
            // 槽位已展示完整词序/拼音，顶部原句提示会重复显示，直接隐藏
            source.style.display = 'none';

            // ======== 答题进度槽位：不参与自动淡化 ========
            let slotsWrap = panel.querySelector('.phrase-slots');
            if (!slotsWrap) {
                slotsWrap = document.createElement('div');
                slotsWrap.className = 'phrase-slots';
                panel.appendChild(slotsWrap);
            }
            slotsWrap.innerHTML = chars.map((c, i) => {
                const cls = i < next ? 'done' : (i === next ? 'current' : 'pending');
                const pinyin = pinyinOn && pinyins[i]
                    ? `<span class="slot-pinyin">${esc(pinyins[i])}</span>` : '';
                return `<div class="phrase-slot ${cls}"><span class="slot-char">${esc(c)}</span>${pinyin}</div>`;
            }).join('');

            // ======== 所有提示都保留一个语音播放按钮 ========
            let replay = panel.querySelector('.build-replay-btn');
            if (!replay) {
                replay = document.createElement('button');
                replay.type = 'button';
                replay.className = 'build-replay-btn';
                replay.textContent = '🔊';
                replay.title = '再听一次';
                replay.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const game = App.get('game');
                    if (game && typeof game.replayTarget === 'function') game.replayTarget();
                });
                panel.appendChild(replay);
            }

            if (next >= chars.length) effects.celebratePhraseCompletion();
            requestAnimationFrame(() => exports.positionBuildHint());
        };

        /** 拼一拼：答对一个字 */
        exports.handleBuildCorrect = function (element) {
            const chars = state.get('phraseChars') || [];
            const nextIdx = state.get('phraseNextIdx') || 0;
            if (nextIdx >= chars.length) return;   // 已完成，忽略多余点击
            const game = App.get('game');

            effects.celebrateHit(element);
            // 命中放大后收走：只处理被点中的这一个，其余泡泡继续飞（不清屏）
            if (game && typeof game.popOutFlying === 'function') game.popOutFlying(element);
            else if (game && typeof game.fadeOutFlying === 'function') game.fadeOutFlying(element);
            audio.playSound('phrase');

            const next = nextIdx + 1;
            // 古诗等长内容：一句拼完换下一句，不推进"答对一题"的进度
            const lines = state.get('buildLines') || [];
            const lineIdx = state.get('buildLineIdx') || 0;
            // 真正的古诗 = 当前题本身带 lines（多句）；普通成语/词语只有一句，
            // 不能因为 buildLines 非空就当成古诗，否则整词完成的朗读也会被 1.5s 掐断。
            const currentTarget = state.get('currentTarget');
            const poemTarget = !!(currentTarget && Array.isArray(currentTarget.lines) && currentTarget.lines.length > 1);
            let advancedLine = null;
            if (next >= chars.length && lines.length > 1 && lineIdx < lines.length - 1) {
                advancedLine = lines[lineIdx + 1];
                state.set('buildLineIdx', lineIdx + 1);
                state.set('phraseChars', (advancedLine.tokens || []).slice());
                state.set('phrasePinyins', (advancedLine.pinyins || []).slice());
            }
            state.set('phraseNextIdx', advancedLine ? 0 : next);
            // 下一个词可能已作为干扰词在屏上；立即更新它的“当前答案”身份和回收保护。
            App.get('spawn')?.promoteCurrentNeed?.();
            if (game && typeof game.updatePhraseHints === 'function') game.updatePhraseHints();
            if (advancedLine && game && typeof game.updateTargetDisplay === 'function') {
                game.updateTargetDisplay();
            }
            if (advancedLine && game && typeof game.showHint === 'function') game.showHint();

            if (advancedLine) {
                // 换句不清零整题进度：锁定上一句、展示并念出下一句；只报当前目标
                App.get('spawn')?.requestRefill?.();
                const nextLineText = String(advancedLine.text || (advancedLine.tokens || []).join('')).trim();
                if (nextLineText) audio.speakIdiom(nextLineText, lang());
                events.emit(events.EVENTS.CORRECT, { mode: 'build', lineComplete: true });
            } else if (next >= chars.length) {
                // 整句完成 → 计一次目标
                exports.awardCorrect(state.get('streak'));
                audio.playSound('success');
                // 锁定，等待下一题，防止完成瞬间重复点击
                if (game && typeof game.lockCurrentTarget === 'function') game.lockCurrentTarget();
                // 不清屏：本句已点走的字由命中反馈收走，其余泡泡继续自然飞走
                events.emit(events.EVENTS.CORRECT, { mode: 'build', phraseComplete: true });

                if (poemTarget) {
                    // 古诗：最后一句完成后，直接整首显示 + 整首朗读；
                    // 何时换下一首由 showFullPoem 根据朗读是否结束决定。
                    const fullPoemText = lines.map(l => String(l.text || '').trim()).filter(Boolean).join('。') + '。';
                    const runShow = () => {
                        if (game && typeof game.showFullPoem === 'function') game.showFullPoem(fullPoemText);
                    };
                    if (game && typeof game.runWhenActive === 'function') game.runWhenActive(runShow, 500);
                    else setTimeout(runShow, 500);
                } else {
                    // 普通词语 / 成语 / 词句 / 句子：整条播放一遍，念完再换题（不重复第二遍）。
                    const spoken = state.get('language') === 'en' ? chars.join(' ') : chars.join('');
                    const schedule = (fn, ms) => (game && game.runWhenActive)
                        ? game.runWhenActive(fn, ms) : setTimeout(fn, ms);
                    let advancedNext = false;
                    const finishAndNext = (delay) => {
                        if (advancedNext) return;
                        advancedNext = true;
                        schedule(() => { if (game && game.pickNewTarget) game.pickNewTarget(); }, delay);
                    };
                    audio.speakIdiom(spoken, lang(), { gender: 'male', onDone: () => finishAndNext(700) });
                    // 兜底：TTS 不可用 / 没有触发 onend 时，按字数估算单遍朗读时长
                    const units = state.get('language') === 'en'
                        ? spoken.split(/\s+/).filter(Boolean).length
                        : spoken.replace(/\s/g, '').length;
                    finishAndNext(Math.min(20000, 1200 + units * (state.get('language') === 'en' ? 450 : 330)));
                }
            } else {
                // 继续下一个字：不额外朗读下一个字/提示，补发走随机延迟的成批补发
                App.get('spawn')?.requestRefill?.();
                events.emit(events.EVENTS.CORRECT, { mode: 'build', partial: true });
            }
        };

        /** 拼一拼：答错（温和提示，不归零进度） */
        exports.handleBuildWrong = function (element) {
            effects.showFail(element);
            // 只抖动不移除：错字泡泡继续飞，保持连续流水
            state.set('wrongAttempts', state.get('wrongAttempts') + 1);
            state.set('streak', 0);
            state.set('targetSpawnMiss', 1);   // 下一轮强制刷出当前需要的字
            audio.playSound('fail');

            // 只报当前题目，不额外朗读提示字
            events.emit(events.EVENTS.WRONG, { mode: 'build' });
        };

        // ====== 反向注册：把拼一拼答对/答错的 handler 挂到 modes，
        // 让 modes 不再主动 App.get('utilsGame')。utilsGame 首次在 game 工厂内被实例化，
        // 此时 modes（LOAD_ORDER 排在 game 之前）一定已就绪，直接注册即可。
        const modes = App.get('modes');
        if (modes && typeof modes.registerBuildHandlers === 'function') {
            modes.registerBuildHandlers({
                buildCorrect: exports.handleBuildCorrect,
                buildWrong: exports.handleBuildWrong
            });
        }

    });
})();
