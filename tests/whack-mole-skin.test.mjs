import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

test('打地鼠皮肤：注册 + 小动物 + 主入口加载', () => {
    const source = read('js/skins/whack-mole.js');
    const App = { skins: [] };
    new Function('App', source)(App);
    const skin = App.skins[0];
    assert.equal(skin.id, 'whack-mole');
    assert.equal(skin.name, '打地鼠');
    assert.equal(skin.motion, 'whack-mole-pop');
    assert.equal(skin.spawnPolicy?.whackMole, true);
    assert.equal(skin.decor?.holes, true);
    assert.ok(skin.flying.length >= 8);
    for (const animal of ['🐹', '🐭', '🐿️', '🦔', '🐰', '🐻', '🐼', '🦊']) {
        assert.ok(skin.flying.includes(animal), `missing animal ${animal}`);
    }
    assert.ok(read('js/skin-packages.js').includes("import './skins/whack-mole.js';"));
});

test('打地鼠玩法：每只动物随机快慢 + 随机出现间隔 + 弹出落回，不改变判定', () => {
    const spawn = read('js/spawn.js');
    assert.ok(spawn.includes('function isWhackMole(skin)') || spawn.includes('resolveSkinPolicy(skin)'));
    assert.ok(spawn.includes("flying.classList.add('whack-mole-pop');"));
    assert.ok(spawn.includes('const whackMole = isWhackMole(skin);'));
    assert.ok(!spawn.includes("flying.classList.add('whack-mole-pop');\n                flying.classList.add('flow-down')"));
    assert.ok(spawn.includes("flying.classList.contains('whack-mole-pop')) return;"));

    // 每只动物独立选择因子，包含明显快 / 慢两端。
    assert.ok(spawn.includes('const factors = [0.45, 0.62, 0.78, 0.95, 1.15, 1.4, 1.75, 2.15];'));
    assert.ok(spawn.includes('const factor = factors[Math.floor(Math.random() * factors.length)];'));
    assert.ok(spawn.includes('durSec *= factor;'));
    assert.ok(spawn.includes('let durSec = duration *'));
    assert.ok(spawn.includes("flying.dataset.whackTiming = String(factor);"));
    assert.ok(spawn.includes('flying.style.animationDuration = durSec + \'s\';'));

    // 出现时间随机：短 / 长两端 + 随机抽取，不是固定 interval。
    assert.ok(spawn.includes('function nextSpawnIntervalMs()'));
    assert.ok(spawn.includes('if (!isWhackMoleActive()) return base;'));
    assert.ok(spawn.includes('const factors = [0.35, 0.5, 0.72, 0.95, 1.25, 1.55, 1.9, 2.25];'));
    assert.ok(spawn.includes('const factor = factors[Math.floor(Math.random() * factors.length)];'));
    assert.ok(spawn.includes('return utils.clamp(Math.round(base * factor), 120, 3200);'));
    assert.ok(spawn.includes('}, nextSpawnIntervalMs());'));

    // 少量固定土洞位置：一只动物 / 一个单词占一个洞，随机选空洞，不铺满草地。
    assert.ok(spawn.includes('const WHACK_HOLE_SLOTS = ['));
    assert.ok(spawn.includes('function pickWhackMoleSlot()'));
    assert.ok(spawn.includes('exports.syncWhackHoles = function (enabled)')); // signature kept
    assert.ok(spawn.includes('slots.forEach(slot =>'));
    assert.ok(spawn.includes("hole.style.left = slot.x + '%';"));
    assert.ok(spawn.includes("hole.style.top = slot.y + '%';"));
    assert.ok(spawn.includes('const hole = pickWhackMoleSlot();'));
    assert.ok(spawn.includes('flying.dataset.whackSlot = String(hole.index);'));
    assert.ok(spawn.includes("flying.style.left = slot.x.toFixed(2) + '%';"));
    assert.ok(spawn.includes("flying.style.top = slot.y.toFixed(2) + '%';"));
    assert.ok(spawn.includes('if (isWhackMoleActive()) effectiveCount = Math.min(effectiveCount, WHACK_HOLE_SLOTS.length);'));
    assert.ok(spawn.includes('if (isWhackMoleActive()) {'));
    assert.ok(spawn.includes('if (liveCount >= WHACK_HOLE_SLOTS.length) return;'));
    assert.ok(spawn.includes("if (scatterFree || whackMole) {"));
});

test('打地鼠正确词：不做 currentTime 回卷，自然落回后随机重新弹出', () => {
    const spawn = read('js/spawn.js');
    assert.ok(spawn.includes("if (el.classList.contains('whack-mole-pop')) return;"));
    assert.ok(spawn.includes('function respawnWhackMoleNeed(flying, item, duration, displayText)'));
    assert.ok(spawn.includes('respawnWhackMoleNeed(flying, item, durSec, displayText);'));
    assert.ok(spawn.includes("if (!flying.classList.contains('flow-down') && !flying.classList.contains('whack-mole-pop')) {"));
    assert.ok(spawn.includes("if (!el.classList.contains('flow-down') && !el.classList.contains('whack-mole-pop')) {"));

    const helperStart = spawn.indexOf('function respawnWhackMoleNeed');
    const helperEnd = spawn.indexOf('function scheduleNeedRecycle', helperStart);
    const helper = spawn.slice(helperStart, helperEnd > helperStart ? helperEnd : helperStart + 2500);
    assert.ok(!helper.includes('currentTime'), 'whack-mole recycle must not rewind currentTime');
    assert.ok(helper.includes('exports.spawnFlyingOne(needItem, durSec, skin, laneY, visualH, { startProgress: 0 });'));
});

test('打地鼠外观：土洞草地 + 随机小动物 + 弹出落回 keyframes，仅本皮肤生效', () => {
    const css = read('style-skins.css');
    const scope = '#game-screen.skin-whack-mole';
    const start = css.indexOf('11. 打地鼠');
    assert.ok(start >= 0, 'missing whack-mole CSS section');
    const section = css.slice(start);
    assert.ok(section.includes(scope));
    assert.ok(section.includes(`${scope} .stage::before`));
    assert.ok(section.includes(`${scope} .whack-holes`));
    assert.ok(section.includes(`${scope} .whack-hole`));
    assert.ok(section.includes('radial-gradient(ellipse at center'));   // 6 个常驻土洞，不再重复铺满
    assert.ok(section.includes('content: none !important;'));
    assert.ok(section.includes('width: 76px;'));
    assert.ok(section.includes('height: 34px;'));
    assert.ok(section.includes('transform: translate(-50%, -50%);'));
    assert.ok(section.includes(`${scope} .flying-item.whack-mole-pop`));
    assert.ok(section.includes(`${scope} .flying-item.whack-mole-pop .flying-emoji`));
    assert.ok(section.includes('transform: translate(-50%, -50%);'));
    assert.ok(section.includes('flex-direction: row;'));
    assert.ok(section.includes('gap: 0;'));
    assert.ok(section.includes('padding: 0;'));
    assert.ok(section.includes('--find-label-size:'));
    assert.ok(section.includes('@keyframes whackMolePop'));
    assert.ok(section.includes('@keyframes whackMoleLifetime'));
    assert.ok(section.includes('translateY(-10px)'));
    assert.ok(section.includes('translateY(68px)'));
    assert.ok(!section.includes('\nbody'));
});
