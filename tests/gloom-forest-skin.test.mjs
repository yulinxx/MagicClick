import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

test('幽暗森林皮肤：黑白灰乱形散落皮肤自注册，并从主入口加载', () => {
    const skinSource = read('js/skins/gloom-forest.js');
    const App = { skins: [] };
    new Function('App', skinSource)(App);

    assert.equal(App.skins.length, 1);
    const skin = App.skins[0];
    assert.equal(skin.id, 'gloom-forest');
    assert.equal(skin.name, '幽暗森林');
    assert.equal(skin.spawnPolicy?.scatter, true);
    assert.equal(skin.motion, 'scatter-free');
    assert.ok(Array.isArray(skin.flying) && skin.flying.length > 0);

    const main = read('src/main.ts');
    assert.ok(main.includes("createLazyModules"), '皮肤由组合根的懒加载模块预取');
    assert.ok(read('js/skin-packages.js').includes("import.meta.glob('./skins/*.js')"));
});

test('乱形散落：随机形状 / 随机落点 / 竖屏四向离场，横屏不穿 HUD', () => {
    const spawn = read('js/spawn.js');

    const countMatch = spawn.match(/SCATTER_SHAPE_COUNT\s*=\s*(\d+)/);
    assert.ok(countMatch, 'missing scatter shape count');
    const shapeCount = Number(countMatch[1]);
    assert.ok(shapeCount >= 12, 'need many chaotic shapes');

    assert.ok(spawn.includes("flying.classList.add('scatter-free');"));
    assert.ok(spawn.includes("labelEl.classList.add('chaos-shape-' + shapeIndex);"));
    assert.ok(spawn.includes('SCATTER_TONE_CLASSES'));
    assert.ok(spawn.includes('if (tone) _labelEl.classList.add(tone);'));
    assert.ok(spawn.includes('const shapeIndex = Math.floor(Math.random() * SCATTER_SHAPE_COUNT);'));

    assert.ok(spawn.includes("flying.style.left = (4 + Math.random() * 82).toFixed(2) + '%';"));
    assert.ok(spawn.includes("flying.style.top = (8 + Math.random() * 76).toFixed(2) + '%';"));
    assert.ok(spawn.includes('const angle = Math.random() * Math.PI * 2;'));
    assert.ok(spawn.includes("flying.style.setProperty('--scatter-dx'"));
    assert.ok(spawn.includes("flying.style.setProperty('--scatter-dy', (vertical ? Math.sin(angle) * distance : 0).toFixed(1) + 'px');"),
        '横屏禁止纵向飞散进入顶部 HUD，竖屏保留四向离场');
    assert.ok(spawn.includes('function clampScatterWithinHud(el)'));
    const scatterClamp = spawn.slice(spawn.indexOf('function clampScatterWithinHud'), spawn.indexOf('exports.clampScatterWithinHud'));
    assert.ok(scatterClamp.includes('b.sr.top + topSafePx() + TOP_MOTION_PAD'));
    assert.ok(scatterClamp.includes('b.sr.height - bottomSafePx() - 8'));
    assert.ok(spawn.includes("flying.style.setProperty('--scatter-out-rot'"));
    assert.ok(spawn.includes("flying.style.setProperty('--scatter-in-scale'"));
    assert.ok(spawn.includes("flying.style.setProperty('--scatter-out-scale'"));

    const clampStart = spawn.indexOf('function clampFlyingWithinViewport');
    const clampBody = spawn.slice(clampStart, clampStart + 600);
    assert.ok(clampBody.includes("el.classList.contains('scatter-free')"), 'scatter-free items must not be clamped back');

    const css = read('style-skins.css');
    const scope = '#game-screen.skin-gloom-forest';
    assert.ok(css.includes(scope));
    assert.ok(css.includes(`${scope} .flying-item.scatter-free`));
    assert.ok(css.includes('clip-path:'), 'non-rectangular shapes');
    assert.ok(css.includes(`${scope} .flying-item.scatter-free .flying-label::before`), 'shape lives on separate backdrop');
    assert.ok(css.includes(`${scope} .target-box::before`), 'target shape lives on separate backdrop');
    assert.ok(css.includes('inset: -56px;'), 'expanded shape keeps content inside instead of clipping');
    assert.ok(css.includes('white-space: nowrap !important;'), 'English words cannot wrap');
    assert.ok(css.includes('overflow-wrap: normal !important;'));
    assert.ok(css.includes('word-break: normal !important;'));
    assert.ok(!css.slice(css.indexOf('10. 幽暗森林')).includes('overflow-wrap: anywhere'), 'no accidental anywhere wrapping');
    assert.ok(!css.slice(css.indexOf('10. 幽暗森林')).includes('word-break: break-word'), 'no accidental break-word wrapping');
    assert.ok(css.includes('@keyframes scatterFree'));
    assert.ok(css.includes('translate(var(--scatter-dx, 0px), var(--scatter-dy, 0px))'));
    assert.ok(css.includes('rotate(var(--scatter-out-rot, 0deg))'));
    assert.ok(css.includes('background: #FFFFFF !important;'));
    assert.ok(css.includes('background: #000000 !important;'));
    assert.ok(css.includes('color: #FFFFFF !important;'));
    assert.ok(css.includes('color: #000000 !important;'));
    assert.ok(css.includes('filter: grayscale(1);'), 'force accidental colors into a grayscale base; scraps add black/white/gray tones');
    assert.ok(css.includes('drop-shadow(0 0 2px #FFFFFF)'), 'black scraps need a visible contrasting outline');
    assert.ok(css.includes('drop-shadow(0 0 4px #FFFFFF)'), 'shape edges must stay visible on black forest');
    assert.ok(css.includes('--wolf-eyes:'), 'forest gets wolf-eye foreground decorations');
    assert.ok(css.includes(`${scope} .clouds::before`));
    assert.ok(css.includes(`${scope} .clouds::after`));

    const marker = css.indexOf('10. ????');
    const sceneSection = marker >= 0 ? css.slice(marker) : css;
    assert.ok(!sceneSection.includes('body:has(#game-screen.skin-gloom-forest'), 'scene skin must not restyle other pages');
    assert.ok(!sceneSection.includes('\nbody'), 'scene skin must stay scoped to game screen');
    assert.ok(sceneSection.includes('filter: grayscale(1);'));
    assert.ok(sceneSection.includes(`${scope} `));

    for (let i = 0; i < shapeCount; i++) {
        assert.ok(css.includes(`.flying-label.chaos-shape-${i}`), `missing chaos-shape-${i}`);
    }
});

test('黑白灰：默认白 + 黑反相 + 8 档灰阶，动态 / 静态共用', () => {
    const spawn = read('js/spawn.js');
    const css = read('style-skins.css');
    const scope = '#game-screen.skin-gloom-forest';
    for (const tone of ['', 'chaos-inverted', 'chaos-gray-1', 'chaos-gray-2', 'chaos-gray-3', 'chaos-gray-4', 'chaos-gray-5', 'chaos-gray-6', 'chaos-gray-7', 'chaos-gray-8']) {
        assert.ok(spawn.includes(`'${tone}'`), `missing tone ${tone || 'white'}`);
    }
    const scatterScope = `${scope} .flying-item.scatter-free`;
    assert.ok(css.includes(`${scatterScope} .flying-label.chaos-inverted::before`));
    assert.ok(css.includes(`${scope} .static-bubble.chaos-inverted::before`));
    assert.ok(css.includes(`${scope} .static-token.chaos-inverted:not(.in-slot)::before`));
    for (let i = 1; i <= 8; i++) {
        assert.ok(css.includes(`${scatterScope} .flying-label.chaos-gray-${i}`), `missing flying gray ${i}`);
        assert.ok(css.includes(`${scatterScope} .flying-label.chaos-gray-${i}::before`));
        assert.ok(css.includes(`${scope} .static-bubble.chaos-gray-${i}`), `missing static gray ${i}`);
        assert.ok(css.includes(`${scope} .static-bubble.chaos-gray-${i}::before`));
        assert.ok(css.includes(`${scope} .static-token.chaos-gray-${i}`), `missing token gray ${i}`);
        assert.ok(css.includes(`${scope} .static-token.chaos-gray-${i}`));
    }
});

test('所有球页面：动态 / 静态 / 散落 token 共用随机形状，仍不裁剪文字', () => {
    const staticLayout = read('js/static-layout.js');
    const spawn = read('js/spawn.js');
    const css = read('style-skins.css');
    const scope = '#game-screen.skin-gloom-forest';

    assert.ok(spawn.includes('exports.SCATTER_SHAPE_COUNT = SCATTER_SHAPE_COUNT;'));
    assert.ok(staticLayout.includes('function createFindBubble(item)'));
    assert.ok(staticLayout.includes('function createOrderToken(def, ctx, options)'));
    const findStart = staticLayout.indexOf('function createFindBubble(item)');
    const findEnd = staticLayout.indexOf('function showWrong', findStart);
    const findBody = staticLayout.slice(findStart, findEnd > findStart ? findEnd : findStart + 5000);
    const orderStart = staticLayout.indexOf('function createOrderToken(def, ctx, options)');
    const orderBody = staticLayout.slice(orderStart, orderStart + 2500);

    for (const body of [findBody, orderBody]) {
        assert.ok(body.includes('(currentSkin() || {}).scatter === true'));
        assert.ok(body.includes('spawn.SCATTER_SHAPE_COUNT'));
        assert.ok(body.includes("el.classList.add('chaos-shape-' + shapeIndex);") || body.includes("el.classList.add('chaos-shape-' + Math.floor(Math.random() * shapeCount));"));
        assert.ok(body.includes('spawn.SCATTER_TONE_CLASSES'));
        assert.ok(body.includes('if (tone) el.classList.add(tone);'));
    }
    assert.ok(orderBody.includes('if (tone) el.classList.add(tone);'));

    assert.ok(css.includes(`${scope} .static-bubble::before`));
    assert.ok(css.includes(`${scope} .static-bubble.chaos-inverted::before`));
    assert.ok(css.includes(`${scope} .static-token:not(.in-slot)::before`));
    assert.ok(css.includes(`${scope} .static-token.in-slot::before { content: none !important; }`));
    assert.ok(css.includes(`${scope} .static-token.chaos-inverted:not(.in-slot)::before`));
    assert.ok(css.includes(`${scope} .phrase-slot`));
    assert.ok(css.includes(`${scope} .static-slot`));
    assert.ok(css.includes(`${scope} #phrase-slot-panel`));
    assert.ok(css.includes(`${scope} .mode-speed-bar .btn.selected`));

    for (let i = 0; i < 14; i++) {
        assert.ok(css.includes(`.static-bubble.chaos-shape-${i}`), `missing static-bubble shape ${i}`);
        assert.ok(css.includes(`.static-token.chaos-shape-${i}`), `missing static-token shape ${i}`);
    }
});

test('英文单行：scatter-free 皮肤按真实子节点宽度缩放，不换行也不裁剪', () => {
    const spawn = read('js/spawn.js');
    assert.ok(spawn.includes("flying.classList.contains('scatter-free')"));
    assert.ok(spawn.includes('let contentEl = null;'));
    assert.ok(spawn.includes("contentEl = labelEl.querySelector('.word-label') || labelEl.querySelector('span');"));
    assert.ok(spawn.includes('availableForContent'));
    assert.ok(spawn.includes('actualContentWidth = contentEl.offsetWidth;'));
    assert.ok(spawn.includes('corrected = fittedScale * (availableForContent / actualContentWidth) * 0.995;'));
});
