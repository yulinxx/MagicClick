import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

function loadSkins() {
    const App = { skins: [], register() {} };
    const dir = path.join(ROOT, 'js/skins');
    for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.js')) continue;
        new Function('App', read(path.join('js/skins', f)))(App);
    }
    return App.skins;
}

test('底部装饰只给指定的 5 个皮肤，且每款动态不同', () => {
    const skins = loadSkins();
    const withFloor = skins.filter(s => s.decor && s.decor.floor).map(s => ({ id: s.id, motion: s.decor.floor.motion }));
    assert.deepEqual(withFloor.map(s => s.id).sort(), ['candy', 'desert', 'forest', 'jungle', 'ocean']);
    const motions = withFloor.map(s => s.motion);
    assert.equal(new Set(motions).size, motions.length, '每款底部动态应各不相同');
    for (const s of skins.filter(s => s.decor && s.decor.floor)) {
        assert.ok(s.decor.floor.items.length >= 2, `${s.id} 底部装饰至少 2 种`);
    }
});

test('底部装饰：纯装饰层、不拦截点击，并在 game 中随皮肤切换', () => {
    const css = read('style-skins.css');
    const spawn = read('js/spawn.js');
    const game = read('js/game.js');
    assert.ok(spawn.includes('exports.syncSkinFloor = function (skin)'));
    assert.ok(spawn.includes("layer.className = 'skin-floor skin-floor--' + floor.motion;"));
    assert.ok(game.includes('spawn.applySkinDecor(skin);'));
    assert.ok(/\.skin-floor \{[^}]*pointer-events: none;/s.test(css));
    for (const m of ['rise', 'sway', 'roll', 'flutter', 'bounce']) {
        assert.ok(css.includes(`.skin-floor--${m} .skin-floor-item`), `missing motion ${m}`);
    }
});

test('顶部漂浮物：不再被 .stage::before 渐变层遮住', () => {
    const css = read('style-skins.css');
    assert.ok(css.includes('.stage .clouds { z-index: 2; }'));
});
