// ====== layout.js — 跨页面共用几何 / 响应式布局原语 ======
// 纯函数：不读取 DOM / state；所有页面与动态 / 静态模式共用同一套边界、网格与放大规则。
(function () {
    'use strict';

    App.register('layout', function (exports) {
        const EPSILON = 1e-9;

        function clamp(n, min, max) {
            const value = Number.isFinite(Number(n)) ? Number(n) : 0;
            if (max < min) return (min + max) / 2;
            return Math.max(min, Math.min(max, value));
        }

        /** 把 rect 投影为以中心缩放后的矩形。 */
        function scaledRect(rect, scale) {
            const left = Number(rect.left || 0);
            const top = Number(rect.top || 0);
            const width = Math.max(0, Number(rect.width || 0));
            const height = Math.max(0, Number(rect.height || 0));
            const factor = Math.max(0, Number(scale == null ? 1 : scale));
            const cx = left + width / 2;
            const cy = top + height / 2;
            const scaledW = width * factor;
            const scaledH = height * factor;
            return {
                left: cx - scaledW / 2,
                top: cy - scaledH / 2,
                right: cx + scaledW / 2,
                bottom: cy + scaledH / 2,
                width: scaledW,
                height: scaledH,
            };
        }

        /** viewport 支持 DOMRect / Window / {left,top,width,height} / {left,top,right,bottom}。 */
        function isPortrait(viewport) {
            const v = viewport || {};
            const width = Number(v.innerWidth != null ? v.innerWidth : (v.width != null ? v.width : 0));
            const height = Number(v.innerHeight != null ? v.innerHeight : (v.height != null ? v.height : 0));
            return height > width;
        }

        function viewportRect(viewport) {
            const v = viewport || {};
            const left = Number(v.left || 0);
            const top = Number(v.top || 0);
            const width = v.width != null ? Number(v.width)
                : (v.innerWidth != null ? Number(v.innerWidth)
                    : (v.right != null ? Number(v.right) - left : 0));
            const height = v.height != null ? Number(v.height)
                : (v.innerHeight != null ? Number(v.innerHeight)
                    : (v.bottom != null ? Number(v.bottom) - top : 0));
            const right = v.right != null ? Number(v.right) : left + width;
            const bottom = v.bottom != null ? Number(v.bottom) : top + height;
            return { left, top, right, bottom, width, height };
        }

        /** 单轴最小位移：把 [start,end] 夹入 [min,max]；放不下则居中。 */
        function shiftAxis(start, end, min, max) {
            const size = end - start;
            const available = max - min;
            if (!(size > 0)) return 0;
            if (size > available + EPSILON) return (min + max) / 2 - (start + end) / 2;
            if (start < min - EPSILON) return min - start;
            if (end > max + EPSILON) return max - end;
            return 0;
        }

        /** 返回把 rect 夹回 viewport 所需的 {dx,dy}；不修改原 rect。 */
        function shiftRectIntoView(rect, viewport, margin = 4) {
            const v = viewportRect(viewport);
            const pad = Math.max(0, Number(margin) || 0);
            const left = Number(rect.left || 0);
            const top = Number(rect.top || 0);
            const right = rect.right != null ? Number(rect.right) : left + Number(rect.width || 0);
            const bottom = rect.bottom != null ? Number(rect.bottom) : top + Number(rect.height || 0);
            return {
                dx: shiftAxis(left, right, v.left + pad, v.right - pad),
                dy: shiftAxis(top, bottom, v.top + pad, v.bottom - pad),
            };
        }

        /** `clampRectToViewport` 返回 {dx,dy,rect}，rect 为夹回后的坐标。 */
        function clampRectToViewport(rect, viewport, margin = 4) {
            const source = rect || {};
            const shift = shiftRectIntoView(source, viewport, margin);
            const left = Number(source.left || 0) + shift.dx;
            const top = Number(source.top || 0) + shift.dy;
            const width = source.width != null ? Number(source.width)
                : Math.max(0, Number(source.right || 0) - Number(source.left || 0));
            const height = source.height != null ? Number(source.height)
                : Math.max(0, Number(source.bottom || 0) - Number(source.top || 0));
            return {
                ...shift,
                rect: { left, top, right: left + width, bottom: top + height, width, height },
            };
        }

        /**
         * 点击放大的公共约束：在不改变 flying transform 的前提下，
         * 用 independent `scale` + `translate` 把放大后的完整矩形夹回 viewport。
         * 返回 {scale, translateX, translateY}；空间不足时适度降低放大倍数，而不是让内容出屏。
         */
        function computePopFit(rect, viewport, desiredScale = 1.35, margin = 4) {
            const source = rect || {};
            const v = viewportRect(viewport);
            const pad = Math.max(0, Number(margin) || 0);
            const width = Math.max(1, Number(source.width || 0));
            const height = Math.max(1, Number(source.height || 0));
            const availableW = Math.max(1, v.width - pad * 2);
            const availableH = Math.max(1, v.height - pad * 2);
            const wanted = Math.max(1, Number(desiredScale) || 1);
            const scale = clamp(
                Math.min(wanted, availableW / width, availableH / height),
                0.1,
                wanted,
            );
            const projected = scaledRect(source, scale);
            const shift = shiftRectIntoView(projected, v, pad);
            return { scale, translateX: shift.dx, translateY: shift.dy };
        }

        /**
         * 统一网格选择（静态点选 / 有序拼句 / 其他固定卡片）。
         * cellW/cellH 为每格宽高；score 为当前选择的最大安全内接尺寸。
         */
        function chooseGrid(count, areaW, areaH) {
            const n = Math.max(1, Math.round(Number(count) || 1));
            const width = Math.max(1, Number(areaW) || 1);
            const height = Math.max(1, Number(areaH) || 1);
            let best = { cols: 1, rows: n, cellW: width, cellH: height / n, score: -1 };

            for (let cols = 1; cols <= n; cols++) {
                const rows = Math.ceil(n / cols);
                const cellW = width / cols;
                const cellH = height / rows;
                const score = Math.min(cellW, cellH);
                if (score > best.score) best = { cols, rows, cellW, cellH, score };
            }
            return best;
        }

        /** 返回按行优先排列、末行居中 / 整行补齐的 N 个网格位置。 */
        function gridPositions(count, areaLeft, areaTop, areaW, areaH, grid = chooseGrid(count, areaW, areaH)) {
            const n = Math.max(0, Math.round(Number(count) || 0));
            if (!n) return [];
            const cols = Math.max(1, grid.cols || 1);
            const cellW = Number(grid.cellW != null ? grid.cellW : areaW / cols);
            const cellH = Number(grid.cellH != null ? grid.cellH : areaH / Math.max(1, grid.rows || Math.ceil(n / cols)));
            const totalRows = Math.max(1, Math.ceil(n / cols));
            const lastRowIndex = totalRows - 1;
            const lastRowCount = Math.max(1, n - lastRowIndex * cols);
            const out = [];
            for (let i = 0; i < n; i++) {
                const col = i % cols;
                const row = Math.floor(i / cols);
                const lastRowOffset = row === lastRowIndex && lastRowCount < cols ? (cols - lastRowCount) / 2 : 0;
                out.push({
                    x: areaLeft + cellW * (col + 0.5 + lastRowOffset),
                    y: areaTop + cellH * (row + 0.5),
                    col,
                    row,
                    cellW,
                    cellH,
                });
            }
            return out;
        }

        /**
         * 返回不低于 count 的整齐卡片数量。候选为 cols × rows 完整矩阵；
         * count 已是完整矩阵 / 可居中的数量时保持不变，无法达到时回原数量。
         */
        function symmetricCount(count, min = 1, max = 12) {
            const lower = Math.max(1, Math.round(Number(min) || 1));
            const upper = Math.max(lower, Math.round(Number(max) || lower));
            const n = clamp(Math.round(Number(count) || lower), lower, upper);
            if (n <= lower) return n;
            if (n < 4) return n;
            const candidates = [];
            for (let cols = 2; cols <= upper; cols++) {
                for (let rows = 2; rows <= upper; rows++) {
                    const product = cols * rows;
                    if (product >= lower && product <= upper) candidates.push(product);
                }
            }
            const unique = [...new Set(candidates)].sort((a, b) => a - b);
            const next = unique.find(product => product >= n);
            return next || n;
        }

        exports.clamp = clamp;
        exports.scaledRect = scaledRect;
        exports.isPortrait = isPortrait;
        exports.viewportRect = viewportRect;
        exports.shiftRectIntoView = shiftRectIntoView;
        exports.clampRectToViewport = clampRectToViewport;
        exports.computePopFit = computePopFit;
        exports.chooseGrid = chooseGrid;
        exports.gridPositions = gridPositions;
        exports.symmetricCount = symmetricCount;
    });
})();
