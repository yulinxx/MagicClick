// ====== skins/line-art.fx.js — 线条几何皮肤能力（页面装饰 / 飞行文字装饰）======
// 模板：皮肤能力独立于玩法与核心；核心只调用通用 hook。
(function () {
    'use strict';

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

    function getSkin() {
        return (App.skins || []).find(s => s && s.id === 'line-art') || null;
    }

    const pageDecor = {
        sync({ skinId, modeId } = {}) {
            const gs = document.getElementById('game-screen');
            if (!gs) return;
            let decor = gs.querySelector('.ambient-decor');
            if (!decor) {
                decor = el('div', 'ambient-decor');
                (gs.querySelector('.stage') || gs).appendChild(decor);
            }
            decor.querySelectorAll('.peek-page-shape').forEach(n => n.remove());
            if (skinId !== 'line-art') return;
            // peek 模式自己有整页图形，避免重复叠加
            if (modeId === 'peek' || gs.classList.contains('peek-mode')) return;
            const shapes = App.get('peekShapes');
            if (!shapes || !shapes.makeShape) return;
            const stage = gs.querySelector('.stage') || gs;
            const width = decor.clientWidth || stage.clientWidth || window.innerWidth;
            const height = decor.clientHeight || stage.clientHeight || window.innerHeight;
            const count = 14 + Math.floor(Math.random() * 6);
            for (let i = 0; i < count; i++) {
                const kinds3d = ['cube', 'cylinder', 'sphere', 'cone', 'pyramid', 'prism', 'doublePyramid'];
                const kinds2d = ['rect', 'tri', 'circle', 'ring', 'diamond', 'hexagon', 'pentagon', 'octagon', 'trapezoid', 'parallelogram', 'star4', 'star5'];
                const kindsComplex = ['crystal', 'nestedStar', 'gem', 'spiral', 'flower', 'wireCube', 'compound', 'spiro', 'spiro2'];
                let pool = Math.random() < 0.45 ? kinds3d : kinds2d;
                if (Math.random() < 0.18) pool = kindsComplex;
                const kind = choice(pool);
                const size = rand(40, 110);
                const wrap = el('div', 'peek-shape peek-page-shape' + (Math.random() < 0.35 ? ' is-animated' : ''));
                wrap.style.width = size.toFixed(0) + 'px';
                wrap.style.height = size.toFixed(0) + 'px';
                wrap.style.left = shapes.randomCenterPercent(width, size, 6).toFixed(2) + '%';
                wrap.style.top = shapes.randomCenterPercent(height, size, 10).toFixed(2) + '%';
                wrap.style.zIndex = '1';
                wrap.style.opacity = rand(0.28, 0.62).toFixed(2);
                wrap.style.transform = `translate(-50%, -50%) rotate(${rand(-18, 18).toFixed(1)}deg)`;
                if (wrap.classList.contains('is-animated')) {
                    wrap.style.animationDuration = rand(4, 7).toFixed(2) + 's';
                    wrap.style.animationDelay = (-rand(0, 5)).toFixed(2) + 's';
                }
                wrap.appendChild(shapes.makeShape(kind, size));
                decor.appendChild(wrap);
            }
        }
    };

    const flyingLabel = {
        decorate(labelEl) {
            if (!labelEl || labelEl.querySelector('.lineart-label-shape')) return;
            const svg = svgEl('svg', { class: 'lineart-label-shape', viewBox: '0 0 100 60', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
            const mk = (tag, attrs) => svgEl(tag, attrs);
            const palettes = [
                { fill:'#F6F1D8', side:'#E7D89A', top:'#FBF7E8', stroke:'#B59A3A' },
                { fill:'#DCECF8', side:'#B7D4EC', top:'#EDF6FD', stroke:'#4A7FAF' },
                { fill:'#E4F1E4', side:'#BFDABC', top:'#F0F8F0', stroke:'#5E9A6A' },
                { fill:'#F2E4DF', side:'#E4C9C0', top:'#FAF0ED', stroke:'#B07A6A' },
                { fill:'#EAE3F4', side:'#D2C4E6', top:'#F4F0FA', stroke:'#7A5E9A' },
                { fill:'#FBEBD3', side:'#F0D39F', top:'#FFF7E7', stroke:'#D08A2E' },
                { fill:'#DFF1F1', side:'#BFE0E0', top:'#EFF9F9', stroke:'#4F9A9A' }
            ];
            const pal = choice(palettes);
            const dashed = Math.random() < 0.22 ? '4 3' : 'none';
            const sw = '1.8';
            const kinds = ['rect','round','circle','diamond','hex','tri','parallelogram','pill','pentagon','octagon','star','trapezoid','cube','prism','cylinder','ribbon','badge','star4'];
            const kind = choice(kinds);
            const ox = (Math.random() * 10 - 5).toFixed(1);
            const oy = (Math.random() * 6 - 3).toFixed(1);
            const g = mk('g', { transform: `translate(${ox} ${oy})` });

            if (kind === 'cube') {
                g.appendChild(mk('polygon',{points:'10,18 50,4 90,18 50,32',fill:pal.top,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
                g.appendChild(mk('polygon',{points:'10,18 50,32 50,58 10,44',fill:pal.side,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
                g.appendChild(mk('polygon',{points:'50,32 90,18 90,44 50,58',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'prism') {
                g.appendChild(mk('polygon',{points:'10,52 50,8 90,52',fill:pal.top,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
                g.appendChild(mk('polygon',{points:'10,52 50,8 42,58 2,58',fill:pal.side,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
                g.appendChild(mk('polygon',{points:'90,52 50,8 58,58 98,58',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'cylinder') {
                g.appendChild(mk('ellipse',{cx:50,cy:14,rx:38,ry:10,fill:pal.top,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
                g.appendChild(mk('path',{d:'M12,14 L12,44 A38,10 0 0,0 88,44 L88,14',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
                g.appendChild(mk('ellipse',{cx:50,cy:44,rx:38,ry:10,fill:pal.side,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
                g.appendChild(mk('path',{d:'M12,44 A38,10 0 0,1 88,44',fill:'none',stroke:pal.stroke,'stroke-width':'1','stroke-dasharray':'3 2',opacity:'0.7'}));
            } else if (kind === 'star') {
                g.appendChild(mk('polygon',{points:'50,3 58,20 77,20 62,32 67,50 50,39 33,50 38,32 23,20 42,20',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'star4') {
                g.appendChild(mk('polygon',{points:'50,2 58,22 98,30 58,38 50,58 42,38 2,30 42,22',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'pentagon') {
                g.appendChild(mk('polygon',{points:'50,3 93,24 76,56 24,56 7,24',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'octagon') {
                g.appendChild(mk('polygon',{points:'30,4 70,4 96,18 96,42 70,56 30,56 4,42 4,18',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'trapezoid') {
                g.appendChild(mk('polygon',{points:'22,6 78,6 96,54 4,54',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-linejoin':'round','stroke-dasharray':dashed}));
            } else if (kind === 'badge') {
                g.appendChild(mk('circle',{cx:50,cy:28,r:24,fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
                g.appendChild(mk('circle',{cx:50,cy:28,r:17,fill:'none',stroke:pal.stroke,'stroke-width':'1',opacity:'0.55'}));
            } else if (kind === 'ribbon') {
                g.appendChild(mk('path',{d:'M8,18 C20,8 40,10 50,18 C60,10 80,8 92,18 L92,42 C80,52 60,50 50,42 C40,50 20,52 8,42 Z',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'diamond') {
                g.appendChild(mk('polygon',{points:'50,3 97,30 50,57 3,30',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'hex') {
                g.appendChild(mk('polygon',{points:'20,4 80,4 97,30 80,56 20,56 3,30',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'tri') {
                g.appendChild(mk('polygon',{points:'50,3 97,57 3,57',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'parallelogram') {
                g.appendChild(mk('polygon',{points:'18,4 97,4 82,56 3,56',fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed,'stroke-linejoin':'round'}));
            } else if (kind === 'circle') {
                g.appendChild(mk('ellipse',{cx:50,cy:30,rx:46,ry:26,fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
            } else if (kind === 'pill') {
                g.appendChild(mk('rect',{x:3,y:10,width:94,height:40,rx:20,ry:20,fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
            } else if (kind === 'round') {
                g.appendChild(mk('rect',{x:4,y:4,width:92,height:52,rx:16,ry:16,fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
            } else {
                g.appendChild(mk('rect',{x:4,y:4,width:92,height:52,fill:pal.fill,stroke:pal.stroke,'stroke-width':sw,'stroke-dasharray':dashed}));
            }
            svg.appendChild(g);
            const pos = labelEl.style.position;
            if (!pos || pos === 'static') labelEl.style.position = 'relative';
            labelEl.insertBefore(svg, labelEl.firstChild);
        }
    };

    // attach to skin manifest (template: skin owns its capabilities)
    const skin = getSkin();
    if (skin) {
        skin.pageDecor = pageDecor;
        skin.flyingLabel = flyingLabel;
    }

    // also register as module for generic lookup
    App.register('lineArtFx', function (exports) {
        exports.pageDecor = pageDecor;
        exports.flyingLabel = flyingLabel;
    });
})();
