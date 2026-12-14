// ====== peek.js — 「遮遮看」玩法内核 ======
// 多选一认字：候选字/词被线条几何图形部分遮挡，孩子靠露出的部分认出目标并点击。
//   - 点对：揭开卡片 + 计分 + 下一题
//   - 点错：抖动 + 记错，卡片保持遮挡可继续猜
// 计分/换题复用现有 utilsGame / game 接口。

(function () {
    'use strict';

    App.register('peek', function (exports, App) {
        const state = App.get('state');
        const utils = App.get('utils');
        const SVG_NS = 'http://www.w3.org/2000/svg';

        let _busy = false;
        let _seq = 0; // 防止异步回调作用到旧一题

        function actions() { return App.get('gameActions'); }
        function schedule(fn, ms) {
            if (actions().has('runWhenActive')) actions().run('runWhenActive', fn, ms);
            else setTimeout(fn, ms);
        }
        function el(tag, cls, attrs) {
            const node = document.createElement(tag);
            if (cls) node.className = cls;
            if (attrs) Object.keys(attrs).forEach(k => node.setAttribute(k, attrs[k]));
            return node;
        }
        function svgEl(tag, attrs) {
            const node = document.createElementNS(SVG_NS, tag);
            Object.keys(attrs || {}).forEach(k => node.setAttribute(k, String(attrs[k])));
            return node;
        }

        function itemText(item) {
            if (!item) return '';
            return String(item.text || item.word || item.char || item.display || item.zh || '').trim();
        }

        function itemKey(item) {
            if (!item) return '';
            return String(item.id || itemKeyFromText(item));
        }
        function itemKeyFromText(item) {
            return itemText(item) + '|' + String(item.pinyin || item.en || item.meaning || '');
        }

        function pickCandidates(target, topic) {
            const pool = (topic && Array.isArray(topic.items)) ? topic.items.slice() : [];
            const tKey = itemKey(target);
            const seen = new Set([tKey]);
            const distractors = [];
            utils.shuffle(pool);
            for (const it of pool) {
                const k = itemKey(it);
                if (!k || seen.has(k)) continue;
                seen.add(k);
                distractors.push(it);
                if (distractors.length >= 5) break;
            }
            // 不足时也至少 2 个候选
            const count = Math.max(2, Math.min(6, distractors.length + 1));
            const picked = [target, ...distractors.slice(0, count - 1)];
            utils.shuffle(picked);
            return picked;
        }

        function rand(min, max) { return min + Math.random() * (max - min); }
        function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

        function randPos(margin) {
            const m = margin || 10;
            return { x: rand(m, 100 - m), y: rand(m, 100 - m) };
        }

        /** 页面级几何图形：平面/立体、实心/空心/虚线，多种绘制 */
        const _shapes = (App.get('peekShapes') || {});
        const makeShape = _shapes.makeShape;
        const placeShape = _shapes.placeShape;

        function revealWord(btn) {
            btn.classList.add('is-revealed');
            btn.classList.remove('is-wrong');
        }
        function shakeWrong(btn) {
            btn.classList.remove('is-wrong');
            void btn.offsetWidth;
            btn.classList.add('is-wrong');
        }

        function layoutPositions(count) {
            // 散落在整页的几个位置（避免挤在一起/贴边）
            const presets = {
                2: [[30, 45], [70, 45]],
                3: [[25, 38], [72, 38], [50, 68]],
                4: [[25, 34], [72, 34], [28, 68], [72, 68]],
                5: [[20, 32], [50, 30], [80, 34], [32, 68], [68, 68]],
                6: [[20, 30], [50, 28], [80, 30], [20, 66], [50, 70], [80, 66]]
            };
            const base = presets[count] || presets[6];
            return base.map(([x, y]) => ({ x: x + rand(-4, 4), y: y + rand(-4, 4) }));
        }

        exports.renderInto = function (layer, targetItem, topic) {
            if (!layer || !targetItem) return;
            _busy = false;
            const seq = ++_seq;
            layer.innerHTML = '';

            const candidates = pickCandidates(targetItem, topic);
            const tKey = itemKey(targetItem);
            const positions = layoutPositions(candidates.length);

            const board = el('div', 'peek-board');
            board.setAttribute('role', 'group');
            board.setAttribute('aria-label', '遮遮看');

            // 级数越高遮挡越多、越不透明
            const levelNum = (actions().run('currentLevelNumber') || 1);
            const lv = Math.max(1, Math.min(5, Number(levelNum) || 1));
            const extraOccluders = lv >= 4 ? 2 : (lv >= 2 ? 1 : 0);
            const occOpacityMin = Math.min(0.9, 0.68 + lv * 0.05);
            const occOpacityMax = Math.min(0.98, 0.86 + lv * 0.025);

            const isLineArt = state.get('currentSkin') === 'line-art';
            // 先放一层背景散落图形（在字下面）——仅 line-art 皮肤
            const bgCount = isLineArt ? (6 + Math.floor(Math.random() * 4)) : 0;
            const layerWidth = layer.clientWidth || globalThis.innerWidth || 1000;
            const layerHeight = layer.clientHeight || globalThis.innerHeight || 700;
            for (let i = 0; i < bgCount; i++) {
                const size = rand(50, 120);
                placeShape(board, {
                    x: _shapes.randomCenterPercent(layerWidth, size, 8),
                    y: _shapes.randomCenterPercent(layerHeight, size, 12), size,
                    z: 1, opacity: rand(0.35, 0.6), animated: Math.random() < 0.35
                });
            }

            // 字（无框）+ 每个字附近放 1 个遮挡图形（压在字上方，偏移露出一部分）
            const wordBtns = [];
            candidates.forEach((item, i) => {
                const pos = positions[i] || randPos(18);
                const btn = el('button', 'peek-word', { type: 'button', 'aria-label': '候选' });
                const isTarget = itemKey(item) === tKey;
                if (isTarget) btn.dataset.target = '1';
                btn.style.left = pos.x.toFixed(2) + '%';
                btn.style.top = pos.y.toFixed(2) + '%';
                const text = el('span', 'peek-text');
                text.textContent = itemText(item);
                btn.appendChild(text);

                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (_busy || seq !== _seq) return;
                    if (!state.get('gameActive') || state.get('paused')) return;
                    if (btn.classList.contains('is-revealed')) return;

                    if (!isTarget) {
                        shakeWrong(btn);
                        actions().run('noteWrongClick');
                        App.get('utilsGame')?.awardWrong?.();
                        App.get('effects')?.showFail?.(btn);
                        App.get('audio')?.playSound?.('fail');
                        schedule(() => actions().run('replayTarget'), 550);
                        return;
                    }

                    _busy = true;
                    revealWord(btn);
                    // 揭开时把压在该字上的遮挡图形淡出
                    board.querySelectorAll('.peek-shape.is-occluder').forEach(s => s.classList.add('is-open'));
                    App.get('utilsGame')?.awardCorrect?.(state.get('streak'));
                    App.get('effects')?.celebrateHit?.(btn);
                    App.get('audio')?.playSound?.('success');
                    const reached = state.get('correctOnce') >= (Number(state.get('targetTotal')) || 20);
                    schedule(() => {
                        if (seq !== _seq) return;
                        _busy = false;
                        if (reached) actions().run('lockCurrentTarget');
                        actions().run('pickNewTarget');
                    }, 900);
                });

                board.appendChild(btn);
                wordBtns.push({ btn, pos, isTarget });
            });

            // 遮挡图形：压在字上方（z>word），偏移放置，只挡住一部分（仅 line-art 皮肤）
            if (isLineArt) wordBtns.forEach(({ pos }) => {
                const ox = rand(-5, 5);
                const oy = rand(-4, 4);
                placeShape(board, {
                    x: pos.x + ox, y: pos.y + oy, size: rand(72, 118),
                    z: 5, opacity: rand(occOpacityMin, occOpacityMax), animated: Math.random() < 0.28,
                    occluder: true
                });
                // 额外遮挡：级数越高越多
                const extraCount = extraOccluders + (Math.random() < (0.35 + lv * 0.08) ? 1 : 0);
                for (let k = 0; k < extraCount; k++) {
                    placeShape(board, {
                        x: pos.x + rand(-10, 10), y: pos.y + rand(-10, 10), size: rand(44, 82),
                        z: 5, opacity: rand(occOpacityMin - 0.08, occOpacityMax - 0.04), animated: Math.random() < 0.25,
                        occluder: true, kind: choice(['rect', 'tri', 'circle', 'ring', 'diamond', 'hexagon'])
                    });
                }
            });

            // 整页额外遮挡层（高等级更密），也压在文字上方但位置随机
            const pageOcc = isLineArt ? (Math.max(0, lv - 1) * 2 + Math.floor(Math.random() * 2)) : 0;
            for (let i = 0; i < pageOcc; i++) {
                placeShape(board, {
                    x: rand(10, 90), y: rand(15, 85), size: rand(56, 100),
                    z: 5, opacity: rand(occOpacityMin - 0.05, occOpacityMax - 0.05), animated: Math.random() < 0.2,
                    occluder: true
                });
            }

            // 前景散落装饰（少量，在字上方但不刻意对准字）
            const fgCount = isLineArt ? (2 + Math.floor(Math.random() * 3)) : 0;
            for (let i = 0; i < fgCount; i++) {
                placeShape(board, {
                    x: rand(8, 92), y: rand(10, 90), size: rand(38, 76),
                    z: 4, opacity: rand(0.35, 0.6), animated: Math.random() < 0.4
                });
            }

            layer.appendChild(board);
        };

        App.get('modes').registerMount('peek', ({ layer, target, topic }) => {
            exports.renderInto(layer, target, topic);
        });

        exports._reset = function () { _busy = false; _seq++; };

    });
})();
