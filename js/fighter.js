// ====== fighter.js — 战斗机模式（可选视觉层）======
(function () {
    'use strict';

    App.register('fighter', function (exports, App) {
        const utils = App.get('utils');
        const state = App.get('state');
        const audio = App.get('audio');
        const config = App.get('config');
        const actions = App.get('gameActions');
        const flyingRegistry = App.get('flyingRegistry');

        let _fighterEl = null;
        let _fighterX = 50;
        let _fighterContainer = null;

        /** 初始化战机 + 绑定事件 */
        exports.init = function () {
            const gameScreen = utils.$('game-screen');
            if (!gameScreen) return;

            // 清理旧的
            const old = utils.$('fighter-container');
            if (old) old.remove();

            _fighterContainer = document.createElement('div');
            _fighterContainer.id = 'fighter-container';
            _fighterContainer.innerHTML = `
                <div id="fighter" class="fighter">
                    <span class="fighter-icon">✈️</span>
                </div>
            `;
            gameScreen.appendChild(_fighterContainer);

            _fighterContainer.classList.add('active');
            _fighterEl = utils.$('fighter');
            _fighterEl.style.left = _fighterX + '%';

            // 绑定战机跟随 + 发射
            // 用 capture 模式 + 不冒泡，避免和 spawn 的 flying.onclick 冲突
            gameScreen.addEventListener('mousemove', onMove);
            gameScreen.addEventListener('touchmove', onMove, { passive: true });
            gameScreen.addEventListener('click', onFire);
        };

        /** 禁用（退出游戏时清理） */
        exports.disable = function () {
            if (_fighterContainer) {
                _fighterContainer.classList.remove('active');
            }
            const gameScreen = utils.$('game-screen');
            if (gameScreen) {
                gameScreen.removeEventListener('mousemove', onMove);
                gameScreen.removeEventListener('touchmove', onMove);
                gameScreen.removeEventListener('click', onFire);
            }
        };

        function onMove(e) {
            if (!state.get('fighterMode') || !state.get('gameActive') || state.get('paused')) return;
            const rect = utils.$('game-screen').getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            _fighterX = Math.max(5, Math.min(95, ((clientX - rect.left) / rect.width) * 100));
            if (_fighterEl) _fighterEl.style.left = _fighterX + '%';
        }

        /** 当前应该打中的文字（按模式取：拼一拼=下一个字，配一配=答案字，其它=目标文字） */
        function getTargetText() {
            const mode = state.get('currentMode');
            if (mode === 'build') return App.get('orderedRound').currentToken();
            if (mode === 'match') return state.get('pairAnswerChar') || null;
            const t = state.get('currentTarget');
            if (!t) return null;
            // 显示形态统一交给 modes.displayTextFor（含简繁随机/大小写），与泡泡 dataset 同源
            const modes = App.get('modes');
            return (modes && typeof modes.displayTextFor === 'function') ? modes.displayTextFor(t) : t.text;
        }

        function onFire(e) {
            if (!state.get('fighterMode') || !state.get('gameActive') || state.get('paused')) return;

            // 触屏 tap 不会触发 touchmove → 先把战机对齐到点击位置再发射，
            // 否则导弹从旧位置射出永远打不中（手机上"完全打不中"的根因）
            if (e && typeof e.clientX === 'number' && e.clientX > 0) {
                const rect = utils.$('game-screen').getBoundingClientRect();
                _fighterX = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
                if (_fighterEl) _fighterEl.style.left = _fighterX + '%';
            }

            audio.playSound('shoot');

            const missile = document.createElement('div');
            missile.className = 'missile';
            missile.style.left = _fighterX + '%';
            utils.$('game-screen').appendChild(missile);

            // 导弹飞行时长跟速度档联动：速度快 → 导弹也快，
            // 否则高速档下目标漂移距离超过命中窗口，永远打不中
            const speedDur = config.SPEED_MAP[state.get('speedLevel')] || 10;
            const duration = Math.min(450, Math.max(180, speedDur * 30));
            let startTime = null;   // 用首帧时间，避免负 progress 导致首帧跳到屏幕外
            let hitDone = false;

            function step(now) {
                if (hitDone) return;
                // 暂停/退出/导弹已被清理时立即终止，避免零尺寸矩形误撞
                if (!missile.isConnected || state.get('paused') || !state.get('gameActive')) {
                    hitDone = true;
                    missile.remove();
                    return;
                }
                if (startTime === null) startTime = now;
                const progress = Math.min(1, (now - startTime) / duration);
                const currentTop = 90 - progress * 95;
                missile.style.top = currentTop + '%';

                // 子弹弹头逐帧碰撞检测
                const mr = missile.getBoundingClientRect();
                const tipX = mr.left + mr.width / 2;
                const tipY = mr.top;
                const MARGIN = 16;
                const targetText = getTargetText();
                let victim = null;
                let nearestDistance = Infinity;
                for (const el of flyingRegistry.list()) {
                    if (el.classList.contains('already-clicked')) continue;
                    if (el.classList.contains('target-expired') || el.classList.contains('math-choice-expired')) continue;   // 上一题残留的过期选项，子弹直接穿过
                    let r = el.getBoundingClientRect();
                    // 拆字/反义词模式容器 0 尺寸，用标签实际矩形做碰撞
                    if (!r.width || !r.height) {
                        const lb = el.querySelector('.flying-label');
                        if (!lb) continue;
                        r = lb.getBoundingClientRect();
                        if (!r.width || !r.height) continue;
                    }
                    if (tipX >= r.left - MARGIN && tipX <= r.right + MARGIN &&
                        tipY >= r.top - MARGIN && tipY <= r.bottom + MARGIN) {
                        // 多个泡泡的容差区域重叠时，只结算离弹头最近的真实碰撞对象。
                        // 不能按答案文本改选另一个泡泡，否则会出现没打到的答案被收走。
                        const dx = Math.max(r.left - tipX, 0, tipX - r.right);
                        const dy = Math.max(r.top - tipY, 0, tipY - r.bottom);
                        const distance = dx * dx + dy * dy;
                        if (distance < nearestDistance) {
                            nearestDistance = distance;
                            victim = el;
                        }
                    }
                }
                if (victim) {
                    hitDone = true;
                    missile.remove();
                    const item = victim._itemData || { text: victim.dataset.itemText, emoji: '' };
                    const verdict = actions.run('handleFlyingClick', victim, item, victim.dataset.itemText);
                    const verdictModes = App.get('modes');
                    // 答题锁定期、过期选项或其它忽略结果都不能由战斗层强制删除。
                    if (verdict && verdict.outcome === verdictModes.VERDICT.WRONG) {
                        // 错误反馈：被打中的泡泡坠落消失；正确目标轻提示（读音由通用错题逻辑负责）
                        victim.classList.add('already-clicked');
                        dropWrongBubble(victim);
                        hintCorrectTarget(targetText);
                    }
                    return;
                }

                if (progress < 1) {
                    requestAnimationFrame(step);
                } else {
                    // 未打中：子弹飞出屏幕即可，不要任何特效
                    missile.remove();
                }
            }
            requestAnimationFrame(step);
        }
        function dropWrongBubble(el) {
            if (!el) return;
            try { el.style.animationPlayState = 'paused'; } catch (_e) { /* ignore */ }
            try {
                const anim = el.animate([
                    { translate: '0px 0px', rotate: '0deg', scale: '1', opacity: 1 },
                    { translate: '0px 14px', rotate: '-8deg', scale: '0.96', opacity: 0.95, offset: 0.25 },
                    { translate: '0px 180px', rotate: '20deg', scale: '0.72', opacity: 0 }
                ], { duration: 460, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
                anim.onfinish = () => removeHitBubble(el);
            } catch (_e) {
                // fallback
                el.style.transition = 'translate .42s ease-in, rotate .42s ease-in, scale .42s ease-in, opacity .42s ease-in';
                el.style.translate = '0px 160px';
                el.style.rotate = '18deg';
                el.style.scale = '.75';
                el.style.opacity = '0';
                setTimeout(() => removeHitBubble(el), 460);
            }
        }

        function removeHitBubble(el) {
            if (!el) return;
            if (el._needRecycleTimer) clearTimeout(el._needRecycleTimer);
            const list = flyingRegistry.list() || [];
            const index = list.indexOf(el);
            if (index >= 0) list.splice(index, 1);
            if (el.parentNode) el.parentNode.removeChild(el);
            else if (el.isConnected) el.remove();
        }

        function hintCorrectTarget(targetText) {
            if (!targetText) return;
            const candidates = Array.from(flyingRegistry.list() || [])
                .filter(el => el && el.isConnected
                    && !el.classList.contains('already-clicked')
                    && !el.classList.contains('target-expired')
                    && !el.classList.contains('math-choice-expired')
                    && el.dataset.itemText === targetText);
            candidates.slice(0, 2).forEach(el => {
                try {
                    el.animate([
                        { scale: '1', filter: 'brightness(1)' },
                        { scale: '1.12', filter: 'brightness(1.25)', offset: 0.35 },
                        { scale: '0.98', filter: 'brightness(1.05)', offset: 0.65 },
                        { scale: '1', filter: 'brightness(1)' }
                    ], { duration: 650, easing: 'ease-out' });
                } catch (_e) { /* ignore */ }
                // 轻量可见描边
                el.classList.add('fighter-hint-target');
                setTimeout(() => el.classList.remove('fighter-hint-target'), 700);
            });
        }

        exports.onFire = onFire;
    });
})();
