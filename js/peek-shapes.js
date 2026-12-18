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

        /** 按图形尺寸和旋转外接范围计算居中随机区间，避免贴边或被舞台裁掉。 */
        function randomCenterPercent(spanPx, sizePx, minPercent) {
            const span = Math.max(1, Number(spanPx) || 1);
            const size = Math.max(0, Number(sizePx) || 0);
            // 18 度旋转时外接正方形半宽约为 0.655 倍边长，再留 8px 视觉间距
            const clearancePx = size * 0.66 + 8;
            const lower = Math.min(50, Math.max(Number(minPercent) || 0, clearancePx / span * 100));
            return rand(lower, 100 - lower);
        }

        function makeShape(kind, _size) {
            const s = svgEl('svg', { viewBox: '0 0 40 40', width: '100%', height: '100%', 'aria-hidden': 'true' });
            const palettes = [
                { a: '#E7F1FB', b: '#A9CBEA', c: '#CFE3F6', stroke: '#4A7FAF', edge: '#7AA7CF' },
                { a: '#FBF1D8', b: '#EBCF84', c: '#F5E4AE', stroke: '#B8922E', edge: '#D6B45A' },
                { a: '#E8F5EA', b: '#B7DCBF', c: '#D5ECD8', stroke: '#5E9A6A', edge: '#8FC29A' },
                { a: '#F6EAE8', b: '#E8C7BE', c: '#F2DCD6', stroke: '#C07A6A', edge: '#D8A396' },
                { a: '#EFE8F7', b: '#D2C3E8', c: '#E5D9F1', stroke: '#7A63A3', edge: '#A995C8' },
                { a: '#E6F6F6', b: '#BFE3E2', c: '#D6EEEE', stroke: '#4F9A9A', edge: '#85C2C1' },
                { a: '#FDEFD9', b: '#F2D0A0', c: '#FAE2BE', stroke: '#D08A3A', edge: '#E8B06A' }
            ];
            const col = choice(palettes);
            const dashed = Math.random() < 0.12;
            const dash = dashed ? '2.5 2' : 'none';
            const sw = '1.1';
            const line = { stroke: col.stroke, 'stroke-width': sw, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': dash };
            const edge = { stroke: col.edge, 'stroke-width': '0.8', 'stroke-dasharray': '2 1.8', fill: 'none', 'stroke-linecap': 'round' };
            const P = (pts) => pts.map(p => p.join(',')).join(' ');

            if (kind === 'cube') {
                s.appendChild(svgEl('polygon', Object.assign({ points: P([[8,13],[20,7],[32,13],[20,19]]), fill: col.a }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points: P([[8,13],[20,19],[20,33],[8,27]]), fill: col.c }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points: P([[20,19],[32,13],[32,27],[20,33]]), fill: col.b }, line)));
                s.appendChild(svgEl('line', Object.assign({ x1:20,y1:19,x2:20,y2:33 }, edge, { 'stroke-dasharray':'none', opacity:'0.35' })));
            } else if (kind === 'cylinder') {
                s.appendChild(svgEl('ellipse', Object.assign({ cx:20,cy:12,rx:11,ry:4.8, fill:col.a }, line)));
                s.appendChild(svgEl('path', Object.assign({ d:'M9,12 L9,28 A11,4.8 0 0,0 31,28 L31,12', fill:col.c }, line)));
                s.appendChild(svgEl('ellipse', Object.assign({ cx:20,cy:28,rx:11,ry:4.8, fill:col.b }, line)));
                s.appendChild(svgEl('path', Object.assign({ d:'M9,28 A11,4.8 0 0,1 31,28' }, edge)));
            } else if (kind === 'sphere') {
                const gid = 'pg' + Math.floor(Math.random() * 1e6);
                const defs = svgEl('defs', {});
                const grad = svgEl('radialGradient', { id: gid, cx: '35%', cy: '32%', r: '68%' });
                grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.95' }));
                grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': col.b }));
                defs.appendChild(grad); s.appendChild(defs);
                s.appendChild(svgEl('circle', Object.assign({ cx:20, cy:20, r:12.5, fill:`url(#${gid})` }, line)));
                s.appendChild(svgEl('ellipse', Object.assign({ cx:20, cy:20, rx:12.5, ry:4.5 }, edge)));
                s.appendChild(svgEl('path', { d:'M11,13 C14,11 17,10 20,10', fill:'none', stroke:'#FFFFFF', 'stroke-width':'1.2', 'stroke-linecap':'round', opacity:'0.7' }));
            } else if (kind === 'cone') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,6],[32,30],[8,30]]), fill:col.c }, line)));
                s.appendChild(svgEl('ellipse', Object.assign({ cx:20,cy:30,rx:12,ry:4.2, fill:col.b }, line)));
                s.appendChild(svgEl('path', Object.assign({ d:'M8,30 A12,4.2 0 0,1 32,30' }, edge)));
            } else if (kind === 'pyramid') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[34,30],[20,34],[6,30]]), fill:col.a }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[20,34],[6,30]]), fill:col.c }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[34,30],[20,34]]), fill:col.b }, line)));
                s.appendChild(svgEl('line', Object.assign({ x1:6,y1:30,x2:34,y2:30 }, edge)));
            } else if (kind === 'prism') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[10,30],[20,8],[30,30]]), fill:col.a }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[10,30],[20,8],[20,34],[6,34]]), fill:col.c }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[30,30],[20,8],[20,34],[34,34]]), fill:col.b }, line)));
            } else if (kind === 'doublePyramid') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[31,20],[20,36],[9,20]]), fill:col.a }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[20,36],[9,20]]), fill:col.c, opacity:'0.95' }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[31,20],[20,36]]), fill:col.b, opacity:'0.95' }, line)));
                s.appendChild(svgEl('line', Object.assign({ x1:9,y1:20,x2:31,y2:20 }, edge)));
            } else if (kind === 'rect') {
                s.appendChild(svgEl('rect', Object.assign({ x:7,y:9,width:26,height:22,rx:2.5, fill:col.a }, line)));
                s.appendChild(svgEl('line', { x1:10,y1:13,x2:18,y2:13, stroke:col.edge, 'stroke-width':'0.9', 'stroke-linecap':'round', opacity:'0.6' }));
            } else if (kind === 'tri') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,7],[33,33],[7,33]]), fill:col.a }, line)));
            } else if (kind === 'circle') {
                const gid = 'cg' + Math.floor(Math.random()*1e6);
                const defs = svgEl('defs', {});
                const grad = svgEl('radialGradient', { id:gid, cx:'35%', cy:'35%', r:'70%' });
                grad.appendChild(svgEl('stop', { offset:'0%', 'stop-color':'#FFFFFF', 'stop-opacity':'0.55' }));
                grad.appendChild(svgEl('stop', { offset:'100%', 'stop-color':col.b }));
                defs.appendChild(grad); s.appendChild(defs);
                s.appendChild(svgEl('circle', Object.assign({ cx:20,cy:20,r:12.5, fill:`url(#${gid})` }, line)));
            } else if (kind === 'ring') {
                s.appendChild(svgEl('circle', Object.assign({ cx:20,cy:20,r:12, fill:'none' }, line)));
                s.appendChild(svgEl('circle', { cx:20,cy:20,r:7.5, fill:'none', stroke:col.edge, 'stroke-width':'0.9', 'stroke-dasharray':dash }));
            } else if (kind === 'diamond') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[33,20],[20,35],[7,20]]), fill:col.a }, line)));
                s.appendChild(svgEl('line', { x1:20,y1:5,x2:20,y2:35, stroke:col.edge, 'stroke-width':'0.7', opacity:'0.45' }));
            } else if (kind === 'hexagon') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[32,12],[32,28],[20,35],[8,28],[8,12]]), fill:col.a }, line)));
            } else if (kind === 'pentagon') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[34,15],[29,32],[11,32],[6,15]]), fill:col.a }, line)));
            } else if (kind === 'octagon') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[14,6],[26,6],[34,14],[34,26],[26,34],[14,34],[6,26],[6,14]]), fill:col.a }, line)));
            } else if (kind === 'trapezoid') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[13,9],[27,9],[34,31],[6,31]]), fill:col.a }, line)));
            } else if (kind === 'parallelogram') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[12,9],[35,9],[28,31],[5,31]]), fill:col.a }, line)));
            } else if (kind === 'star4') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[24,16],[36,20],[24,24],[20,36],[16,24],[4,20],[16,16]]), fill:col.a }, line)));
            } else if (kind === 'star5') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[24,14],[35,14],[26,21],[29,32],[20,25],[11,32],[14,21],[5,14],[16,14]]), fill:col.a }, line)));
            } else if (kind === 'crystal') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,3],[30,12],[28,30],[20,37],[12,30],[10,12]]), fill:col.a }, line)));
                s.appendChild(svgEl('polygon', { points:P([[20,3],[20,37],[12,30],[10,12]]), fill:col.c, stroke:col.edge, 'stroke-width':'0.8' }));
                s.appendChild(svgEl('polygon', { points:P([[20,3],[30,12],[28,30],[20,37]]), fill:col.b, stroke:col.edge, 'stroke-width':'0.8' }));
                s.appendChild(svgEl('polyline', { points:P([[10,12],[20,16],[30,12]]), fill:'none', stroke:col.stroke, 'stroke-width':'0.8' }));
                s.appendChild(svgEl('line', { x1:20,y1:16,x2:20,y2:37, stroke:col.stroke, 'stroke-width':'0.8' }));
            } else if (kind === 'nestedStar') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,4],[24,14],[35,14],[26,21],[29,32],[20,25],[11,32],[14,21],[5,14],[16,14]]), fill:'none' }, line)));
                s.appendChild(svgEl('polygon', { points:P([[20,10],[22,16],[28,16],[23,20],[25,26],[20,22],[15,26],[17,20],[12,16],[18,16]]), fill:col.c, stroke:col.stroke, 'stroke-width':'0.8', 'stroke-linejoin':'round' }));
            } else if (kind === 'gem') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[12,9],[28,9],[34,18],[20,36],[6,18]]), fill:col.a }, line)));
                s.appendChild(svgEl('polyline', { points:P([[6,18],[34,18]]), fill:'none', stroke:col.stroke, 'stroke-width':'0.8' }));
                s.appendChild(svgEl('polyline', { points:P([[12,9],[16,18],[20,9],[24,18],[28,9]]), fill:'none', stroke:col.stroke, 'stroke-width':'0.75' }));
                s.appendChild(svgEl('polyline', { points:P([[16,18],[20,36],[24,18]]), fill:'none', stroke:col.stroke, 'stroke-width':'0.75' }));
                s.appendChild(svgEl('line', { x1:20,y1:9,x2:20,y2:36, stroke:col.edge, 'stroke-width':'0.7' }));
            } else if (kind === 'spiral') {
                let d = '';
                for (let i = 0; i <= 260; i++) {
                    const t = (Math.PI * 2 * 5.2) * (i / 260);
                    const r = 2 + i * 0.058;
                    d += (i === 0 ? 'M' : 'L') + (20 + Math.cos(t) * r).toFixed(2) + ',' + (20 + Math.sin(t) * r).toFixed(2) + ' ';
                }
                s.appendChild(svgEl('path', { d: d.trim(), fill:'none', stroke:col.stroke, 'stroke-width':'1.1', 'stroke-linecap':'round' }));
            } else if (kind === 'flower') {
                for (let i = 0; i < 6; i++) {
                    const a = (Math.PI * 2 / 6) * i;
                    s.appendChild(svgEl('circle', { cx:(20+Math.cos(a)*7).toFixed(2), cy:(20+Math.sin(a)*7).toFixed(2), r:'6.6', fill:col.a, stroke:col.stroke, 'stroke-width':'0.9', opacity:'0.9' }));
                }
                s.appendChild(svgEl('circle', { cx:20, cy:20, r:'3.2', fill:col.b, stroke:col.stroke, 'stroke-width':'0.8' }));
            } else if (kind === 'wireCube') {
                s.appendChild(svgEl('rect', Object.assign({ x:9,y:13,width:16,height:16, fill:'none' }, line)));
                s.appendChild(svgEl('rect', Object.assign({ x:15,y:7,width:16,height:16, fill:'none' }, line)));
                [[9,13,15,7],[25,13,31,7],[25,29,31,23],[9,29,15,23]].forEach(([x1,y1,x2,y2], idx) => {
                    s.appendChild(svgEl('line', { x1,y1,x2,y2, stroke:col.stroke, 'stroke-width':'1', 'stroke-dasharray': idx===3 ? '2 2' : dash, opacity: idx===3 ? '0.55' : '1' }));
                });
            } else if (kind === 'compound') {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[33,28],[7,28]]), fill:'none' }, line)));
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,35],[33,12],[7,12]]), fill:'none', stroke:col.edge }, line)));
                s.appendChild(svgEl('circle', { cx:20, cy:20, r:'4.5', fill:col.a, stroke:col.stroke, 'stroke-width':'0.9' }));
            } else if (kind === 'spiro' || kind === 'spiro2') {
                const R = kind === 'spiro' ? 15 : 14;
                const r = kind === 'spiro' ? 6 : 5;
                const d = kind === 'spiro' ? 8.5 : 8;
                const turns = kind === 'spiro' ? 6 : 10;
                let path = '';
                const steps = 300;
                for (let i = 0; i <= steps; i++) {
                    const t = (Math.PI * 2 * turns) * (i / steps);
                    const x = 20 + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
                    const y = 20 + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
                    path += (i === 0 ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2) + ' ';
                }
                s.appendChild(svgEl('path', { d: path.trim() + ' Z', fill:'none', stroke:col.stroke, 'stroke-width':'0.85', opacity:'0.95' }));
                s.appendChild(svgEl('circle', { cx:20, cy:20, r:'1.6', fill:col.b, stroke:'none' }));
            } else {
                s.appendChild(svgEl('polygon', Object.assign({ points:P([[20,5],[33,20],[20,35],[7,20]]), fill:col.a }, line)));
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
        exports.randomCenterPercent = randomCenterPercent;
    });
})();
