// ====== peek-shapes.js — 线条几何形状库（供 peek 玩法与 line-art 皮肤复用）======
(function () {
    'use strict';
    App.register('peekShapes', function (exports) {
        const SVG_NS = 'http://www.w3.org/2000/svg';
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
        function rand(min, max) { return min + Math.random() * (max - min); }
        function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

        function makeShape(kind, size) {
            const s = svgEl('svg', { viewBox: '0 0 40 40', width: '100%', height: '100%', 'aria-hidden': 'true' });
            const palette = [
                { a: '#DCEAF8', b: '#9FC0E3', c: '#B9D3EC', stroke: '#4A7FAF' },
                { a: '#F3E7C8', b: '#E2C98A', c: '#ECDCA8', stroke: '#B08A3E' },
                { a: '#E2EFE3', b: '#A9D0AE', c: '#C6E2C9', stroke: '#5E9A6A' },
                { a: '#ECE4F3', b: '#CBB7DD', c: '#DDD0E9', stroke: '#7A5E9A' },
                { a: '#F5E6E2', b: '#E2BDB3', c: '#F0D4CC', stroke: '#B07A6A' }
            ];
            const col = choice(palette);
            const dashed = Math.random() < 0.35;
            const dash = dashed ? '3 2' : 'none';
            const sw = '1.2';

            if (kind === 'cube') {
                s.appendChild(svgEl('polygon', { points: '8,14 20,6 32,14 20,22', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '8,14 20,22 20,36 8,28', fill: col.c, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '20,22 32,14 32,28 20,36', fill: col.b, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                if (dashed) s.appendChild(svgEl('line', { x1: '8', y1: '28', x2: '32', y2: '14', stroke: col.stroke, 'stroke-width': '0.8', 'stroke-dasharray': '2 2', opacity: '0.5' }));
            } else if (kind === 'cylinder') {
                s.appendChild(svgEl('ellipse', { cx: '20', cy: '11', rx: '11', ry: '5', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('path', { d: 'M9,11 L9,29 A11,5 0 0,0 31,29 L31,11', fill: col.c, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('ellipse', { cx: '20', cy: '29', rx: '11', ry: '5', fill: col.b, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('path', { d: 'M9,29 A11,5 0 0,1 31,29', fill: 'none', stroke: col.stroke, 'stroke-width': '0.8', 'stroke-dasharray': '2 2', opacity: '0.7' }));
            } else if (kind === 'sphere') {
                const gid = 'pg' + Math.floor(Math.random() * 1e6) + '_' + Math.floor(Math.random() * 1e6);
                const defs = svgEl('defs', {});
                const grad = svgEl('radialGradient', { id: gid, cx: '35%', cy: '35%', r: '65%' });
                grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.9' }));
                grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': col.b }));
                defs.appendChild(grad); s.appendChild(defs);
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '13', fill: `url(#${gid})`, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('ellipse', { cx: '20', cy: '20', rx: '13', ry: '5', fill: 'none', stroke: col.stroke, 'stroke-width': '0.7', 'stroke-dasharray': '2 2', opacity: '0.55' }));
            } else if (kind === 'cone') {
                s.appendChild(svgEl('polygon', { points: '20,5 33,31 7,31', fill: col.c, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('ellipse', { cx: '20', cy: '31', rx: '13', ry: '4.5', fill: col.b, stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
                s.appendChild(svgEl('path', { d: 'M7,31 A13,4.5 0 0,1 33,31', fill: 'none', stroke: col.stroke, 'stroke-width': '0.8', 'stroke-dasharray': '2 2', opacity: '0.7' }));
            } else if (kind === 'pyramid') {
                s.appendChild(svgEl('polygon', { points: '20,5 34,30 20,35 6,30', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '20,5 20,35 6,30', fill: col.c, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '20,5 34,30 20,35', fill: col.b, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'rect') {
                s.appendChild(svgEl('rect', { x: '7', y: '9', width: '26', height: '22', rx: '2', fill: Math.random() < 0.5 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
            } else if (kind === 'tri') {
                s.appendChild(svgEl('polygon', { points: '20,7 33,33 7,33', fill: Math.random() < 0.5 ? col.c : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'circle') {
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '12', fill: Math.random() < 0.5 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-dasharray': dash }));
            } else if (kind === 'ring') {
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '12', fill: 'none', stroke: col.stroke, 'stroke-width': '1.8', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '6', fill: 'none', stroke: col.stroke, 'stroke-width': '0.9', opacity: '0.6' }));
            } else if (kind === 'diamond') {
                s.appendChild(svgEl('polygon', { points: '20,5 34,20 20,35 6,20', fill: Math.random() < 0.5 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'hexagon') {
                s.appendChild(svgEl('polygon', { points: '20,5 32,12 32,26 20,33 8,26 8,12', fill: Math.random() < 0.45 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'pentagon') {
                s.appendChild(svgEl('polygon', { points: '20,5 34,15 29,32 11,32 6,15', fill: Math.random() < 0.45 ? col.c : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'octagon') {
                s.appendChild(svgEl('polygon', { points: '14,6 26,6 34,14 34,26 26,34 14,34 6,26 6,14', fill: Math.random() < 0.4 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'trapezoid') {
                s.appendChild(svgEl('polygon', { points: '12,8 28,8 34,32 6,32', fill: Math.random() < 0.45 ? col.b : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'parallelogram') {
                s.appendChild(svgEl('polygon', { points: '12,8 36,8 28,32 4,32', fill: Math.random() < 0.45 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'star4') {
                s.appendChild(svgEl('polygon', { points: '20,4 24,16 36,20 24,24 20,36 16,24 4,20 16,16', fill: Math.random() < 0.5 ? col.c : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'star5') {
                s.appendChild(svgEl('polygon', { points: '20,4 24,14 35,14 26,21 29,32 20,25 11,32 14,21 5,14 16,14', fill: Math.random() < 0.45 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'prism') {
                s.appendChild(svgEl('polygon', { points: '10,28 20,8 30,28', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '10,28 20,8 20,34 6,34', fill: col.c, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('polygon', { points: '30,28 20,8 20,34 34,34', fill: col.b, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            } else if (kind === 'doublePyramid') {
                s.appendChild(svgEl('polygon', { points: '20,3 32,20 20,37 8,20', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
                s.appendChild(svgEl('line', { x1: '8', y1: '20', x2: '32', y2: '20', stroke: col.stroke, 'stroke-width': '0.9', 'stroke-dasharray': '2 2', opacity: '0.7' }));
                s.appendChild(svgEl('line', { x1: '20', y1: '3', x2: '20', y2: '37', stroke: col.stroke, 'stroke-width': '0.8', opacity: '0.5' }));
            } else if (kind === 'crystal') {
                s.appendChild(svgEl('polygon', { points: '20,3 30,12 28,30 20,37 12,30 10,12', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
                s.appendChild(svgEl('polygon', { points: '20,3 20,37 12,30 10,12', fill: col.c, stroke: col.stroke, 'stroke-width': '0.9', opacity: '0.9' }));
                s.appendChild(svgEl('polygon', { points: '20,3 30,12 28,30 20,37', fill: col.b, stroke: col.stroke, 'stroke-width': '0.9', opacity: '0.9' }));
                s.appendChild(svgEl('polyline', { points: '10,12 20,16 30,12', fill: 'none', stroke: col.stroke, 'stroke-width': '0.8' }));
                s.appendChild(svgEl('line', { x1: '20', y1: '16', x2: '20', y2: '37', stroke: col.stroke, 'stroke-width': '0.8' }));
            } else if (kind === 'nestedStar') {
                s.appendChild(svgEl('polygon', { points: '20,4 24,14 35,14 26,21 29,32 20,25 11,32 14,21 5,14 16,14', fill: 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
                s.appendChild(svgEl('polygon', { points: '20,10 22,16 28,16 23,20 25,26 20,22 15,26 17,20 12,16 18,16', fill: col.c, stroke: col.stroke, 'stroke-width': '0.8', 'stroke-linejoin': 'round', opacity: '0.85' }));
            } else if (kind === 'gem') {
                s.appendChild(svgEl('polygon', { points: '12,10 28,10 34,18 20,36 6,18', fill: col.a, stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
                s.appendChild(svgEl('polyline', { points: '6,18 34,18', fill: 'none', stroke: col.stroke, 'stroke-width': '0.9' }));
                s.appendChild(svgEl('polyline', { points: '12,10 16,18 20,10 24,18 28,10', fill: 'none', stroke: col.stroke, 'stroke-width': '0.8' }));
                s.appendChild(svgEl('polyline', { points: '16,18 20,36 24,18', fill: 'none', stroke: col.stroke, 'stroke-width': '0.8' }));
                s.appendChild(svgEl('line', { x1: '20', y1: '10', x2: '20', y2: '36', stroke: col.stroke, 'stroke-width': '0.7', opacity: '0.7' }));
            } else if (kind === 'spiral') {
                let d = 'M20,20 ';
                for (let i = 0; i < 28; i++) {
                    const a = i * 0.42;
                    const r = 2 + i * 0.55;
                    d += (i === 0 ? 'L' : 'L') + (20 + Math.cos(a) * r).toFixed(1) + ',' + (20 + Math.sin(a) * r).toFixed(1) + ' ';
                }
                s.appendChild(svgEl('path', { d: d.trim(), fill: 'none', stroke: col.stroke, 'stroke-width': '1.3', 'stroke-linecap': 'round' }));
            } else if (kind === 'flower') {
                for (let i = 0; i < 6; i++) {
                    const a = (Math.PI * 2 / 6) * i;
                    s.appendChild(svgEl('circle', { cx: (20 + Math.cos(a) * 7).toFixed(1), cy: (20 + Math.sin(a) * 7).toFixed(1), r: '7', fill: 'none', stroke: col.stroke, 'stroke-width': '1', opacity: '0.85' }));
                }
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '3.5', fill: col.b, stroke: col.stroke, 'stroke-width': '0.9' }));
            } else if (kind === 'wireCube') {
                // 线框立方体（虚线隐藏边）
                s.appendChild(svgEl('rect', { x: '9', y: '13', width: '16', height: '16', fill: 'none', stroke: col.stroke, 'stroke-width': '1.1' }));
                s.appendChild(svgEl('rect', { x: '15', y: '7', width: '16', height: '16', fill: 'none', stroke: col.stroke, 'stroke-width': '1.1' }));
                [['9','13','15','7'],['25','13','31','7'],['25','29','31','23'],['9','29','15','23']].forEach(([x1,y1,x2,y2], idx) => {
                    s.appendChild(svgEl('line', { x1, y1, x2, y2, stroke: col.stroke, 'stroke-width': '1', 'stroke-dasharray': idx === 3 ? '2 2' : 'none', opacity: idx === 3 ? '0.55' : '1' }));
                });
            } else if (kind === 'compound') {
                s.appendChild(svgEl('polygon', { points: '20,5 33,28 7,28', fill: 'none', stroke: col.stroke, 'stroke-width': '1.1', 'stroke-linejoin': 'round' }));
                s.appendChild(svgEl('polygon', { points: '20,35 33,12 7,12', fill: 'none', stroke: col.b, 'stroke-width': '1.1', 'stroke-linejoin': 'round', opacity: '0.9' }));
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '5', fill: col.a, stroke: col.stroke, 'stroke-width': '0.8', opacity: '0.8' }));
            } else if (kind === 'spiro' || kind === 'spiro2') {
                // 万花尺（spirograph）曲线：低占比的漂亮复杂图形
                const R = kind === 'spiro' ? 16 : 15;
                const r = kind === 'spiro' ? 6 : 6;
                const d = kind === 'spiro' ? 9 : 8;
                const turns = kind === 'spiro' ? 6 : 10;
                let path = '';
                const steps = 240;
                for (let i = 0; i <= steps; i++) {
                    const t = (Math.PI * 2 * turns) * (i / steps);
                    const x = 20 + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
                    const y = 20 + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
                    path += (i === 0 ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2) + ' ';
                }
                s.appendChild(svgEl('path', { d: path.trim() + ' Z', fill: 'none', stroke: col.stroke, 'stroke-width': '0.9', opacity: '0.9' }));
                s.appendChild(svgEl('circle', { cx: '20', cy: '20', r: '1.8', fill: col.b, stroke: 'none', opacity: '0.7' }));
            } else {
                s.appendChild(svgEl('polygon', { points: '20,5 34,20 20,35 6,20', fill: Math.random() < 0.5 ? col.a : 'none', stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-dasharray': dash }));
            }
            return s;
        }

        function placeShape(board, opts) {
            const kinds3d = ['cube', 'cylinder', 'sphere', 'cone', 'pyramid', 'prism', 'doublePyramid'];
            const kinds2d = ['rect', 'tri', 'circle', 'ring', 'diamond', 'hexagon', 'pentagon', 'octagon', 'trapezoid', 'parallelogram', 'star4', 'star5'];
            const kindsComplex = ['crystal', 'nestedStar', 'gem', 'spiral', 'flower', 'wireCube', 'compound', 'spiro', 'spiro2'];
            let pool = Math.random() < 0.45 ? kinds3d : kinds2d;
            // 复杂图形低占比随机出现
            if (Math.random() < 0.18) pool = kindsComplex;
            const kind = (opts.kind) || choice(pool);
            const size = opts.size || rand(46, 110);
            const wrap = el('div', 'peek-shape' + (opts.occluder ? ' is-occluder' : '') + (opts.animated ? ' is-animated' : ''));
            wrap.style.width = size.toFixed(0) + 'px';
            wrap.style.height = size.toFixed(0) + 'px';
            wrap.style.left = opts.x.toFixed(2) + '%';
            wrap.style.top = opts.y.toFixed(2) + '%';
            wrap.style.zIndex = String(opts.z || 1);
            wrap.style.opacity = (opts.opacity != null ? opts.opacity : rand(0.55, 0.9)).toFixed(2);
            wrap.style.transform = `translate(-50%, -50%) rotate(${rand(-18, 18).toFixed(1)}deg)`;
            if (opts.animated) {
                wrap.style.animationDuration = rand(4, 7).toFixed(2) + 's';
                wrap.style.animationDelay = (-rand(0, 5)).toFixed(2) + 's';
            }
            wrap.appendChild(makeShape(kind, size));
            board.appendChild(wrap);
            return wrap;
        }


        exports.makeShape = makeShape;
        exports.placeShape = placeShape;
        exports.el = el;
        exports.svgEl = svgEl;
        exports.rand = rand;
        exports.choice = choice;
    });
})();
