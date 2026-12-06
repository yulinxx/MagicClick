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
            state.set('streak', streak + 1);
            if (state.get('streak') > state.get('maxStreak')) {
                state.set('maxStreak', state.get('streak'));
            }
            state.addCoins(coins);
            // 连击奖励音效（连击 ≥3）
            if (state.get('streak') >= 3) {
                audio.playSound('combo');
            }
            return { coins, correctOnce: state.get('correctOnce'), streak: state.get('streak') };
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
                return;
            }
            const stage = utils.$('stage') || document.body;
            const stageRect = stage.getBoundingClientRect();
            const panelRect = panel.getBoundingClientRect();
            if (panelRect.height > 0) {
                td.style.top = Math.max(56, Math.round(panelRect.bottom - stageRect.top + 8)) + 'px';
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
            // 进度条（含单个字）
            const fill = utils.$('game-progress-fill');
            if (fill) {
                const done = state.get('correctOnce') || 0;
                const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0;
                fill.style.width = pct + '%';
            }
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

            panel.classList.toggle('phrase-panel-en', state.get('language') === 'en');
            panel.innerHTML = chars.map((c, i) => {
                const cls = i < next ? 'done' : (i === next ? 'current' : 'pending');
                return `<div class="phrase-slot ${cls}"><span class="slot-char">${c}</span><span class="slot-pinyin">${pinyins[i] || ''}</span></div>`;
            }).join('');

            const counter = document.createElement('div');
            counter.className = 'phrase-counter';
            counter.textContent = `⭐ ${next}/${chars.length}`;
            panel.appendChild(counter);

            // 常显题面已经带大朗读按钮时，槽位面板不再重复放一个大按钮；
            // 矮屏上这两个按钮会把词卡区域挤没。隐藏题面时仍保留独立重听入口。
            if (!state.get('showHintAlways')) {
                const replay = document.createElement('button');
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

        /** 兼容旧名 */
        exports.updatePhraseHints = exports.updateBuildHints;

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
            if (advancedLine && state.get('showHintAlways') && typeof game?.updateTargetDisplay === 'function') {
                game.updateTargetDisplay();
            }

            if (advancedLine) {
                // 换句不清零整题进度：锁定上一句、展示下一句；只报当前目标，不报其它
                App.get('spawn')?.requestRefill?.();
                events.emit('answer:correct', { mode: 'build', lineComplete: true });
            } else if (next >= chars.length) {
                // 整句完成 → 计一次目标
                exports.awardCorrect(state.get('streak'));
                audio.playSound('success');
                const spoken = state.get('language') === 'en' ? chars.join(' ') : chars.join('');
                audio.speakTwice(spoken, lang(), state.get('language') === 'en' ? { kind: 'sentence' } : undefined);
                // 锁定，等待下一题，防止完成瞬间重复点击
                const g = App.get('game');
                if (g && typeof g.lockCurrentTarget === 'function') g.lockCurrentTarget();
                // 不清屏：本句已点走的字由命中反馈收走，其余泡泡继续自然飞走
                events.emit('answer:correct', { mode: 'build', phraseComplete: true });
                // 判断是否为古诗且刚好完成了最后一句
                const buildLines = state.get('buildLines') || [];
                const buildLineIdx = state.get('buildLineIdx') || 0;
                const isPoem = buildLines && buildLines.length > 0 && buildLines.some(l => l.tokens && l.tokens.length > 0);
                if (isPoem && buildLineIdx >= buildLines.length - 1) {
                    // 古诗全句完成：延后若干毫秒后显示并朗读全诗
                    const fullPoemText = buildLines.map(l => l.text || '').join('');
                    // 简单去除首尾空白
                    const trimmed = fullPoemText.replace(/^(\s*|\n)+|(\s*|\n)+$/g, '');
                    // 调用游戏内的全诗显示与朗读接口
                    if (game && typeof game.showFullPoem === 'function') {
                        game.showFullPoem(trimmed);
                    } else {
                        // 兜底：直接设置目标文本并朗读
                        const targetEl = utils.$('target-text');
                        if (targetEl) {
                            targetEl.textContent = trimmed;
                            targetEl.dataset.plainText = trimmed;
                            fitTargetText(targetEl);
                        }
                    }
                    // 延后 1.2s 后换题，避免与上一句朗读重叠
                    const g2 = App.get('game');
                    const schedule = (g2 && typeof g2.runWhenActive === 'function')
                        ? (fn, ms) => g2.runWhenActive(fn, ms)
                        : (fn, ms) => setTimeout(fn, ms);
                    schedule(() => {
                        if (g2 && typeof g2.pickNewTarget === 'function') g2.pickNewTarget();
                    }, 1200);
                } else {
                    // 常规换题流程
                    const g2 = App.get('game');
                    const schedule = (g2 && typeof g2.runWhenActive === 'function')
                        ? (fn, ms) => g2.runWhenActive(fn, ms)
                        : (fn, ms) => setTimeout(fn, ms);
                    schedule(() => {
                        if (g2 && typeof g2.pickNewTarget === 'function') g2.pickNewTarget();
                    }, 1000);
                }
            } else {
                // 继续下一个字：不额外朗读下一个字/提示，补发走随机延迟的成批补发
                App.get('spawn')?.requestRefill?.();
                events.emit('answer:correct', { mode: 'build', partial: true });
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
            events.emit('answer:wrong', { mode: 'build' });
        };

        /** 兼容旧名 */
        exports.handlePhraseCorrect = exports.handleBuildCorrect;
        exports.handlePhraseWrong = exports.handleBuildWrong;

    });
})();
