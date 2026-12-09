import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spawn = fs.readFileSync(path.join(ROOT, 'js/spawn.js'), 'utf-8');
const css = fs.readFileSync(path.join(ROOT, 'style-skins.css'), 'utf-8');

test('落雪漂流：正确词不做 currentTime 向前回卷；自然到底后从顶部交接', () => {
    assert.ok(spawn.includes("if (flying.classList.contains('flow-down')) {"), 'snowfall needs a dedicated recycle branch');
    assert.ok(spawn.includes('respawnSnowfallNeed(flying, item, durSec, displayText);'));
    assert.ok(spawn.includes("if (!flying.classList.contains('flow-down') && !flying.classList.contains('whack-mole-pop')) {"));
    assert.ok(spawn.includes("scheduleNeedRecycle(flying, displayText, bornProgress, durSec);"));
    assert.ok(spawn.includes('if (!el.classList.contains(\'flow-down\') && !el.classList.contains(\'whack-mole-pop\')) {'));

    const helperStart = spawn.indexOf('function respawnSnowfallNeed');
    const helperEnd = spawn.indexOf('/** 打地鼠', helperStart);
    assert.ok(helperStart >= 0 && helperEnd > helperStart, 'missing snowfall recycle helper');
    const helper = spawn.slice(helperStart, helperEnd);
    assert.ok(helper.includes('exports.spawnFlyingOne(needItem, durSec, skin, laneY, visualH, { startProgress: 0 });'));
    assert.ok(!helper.includes('currentTime'), 'snowfall handoff must not rewind animation.currentTime');
    assert.ok(!helper.includes('a.pause'), 'snowfall handoff must not pause and rewind');
});

test('落雪漂流：不改飞行中 --fly-rise，避免 CSS 动画终点变化造成瞬间往上跳', () => {
    assert.ok(spawn.includes('function updateSnowfallFlightRange(flying, force)'));
    assert.ok(spawn.includes("if (!force && flying.style.getPropertyValue('--fly-rise')) return;"));
    assert.ok(spawn.includes('updateSnowfallFlightRange(flying, true);'));
    assert.ok(spawn.includes('if (el.classList.contains(\'flow-down\')) updateSnowfallFlightRange(el);'));
});

test('落雪漂流：少量独立雪花从上往下落，仅本皮肤显示，不拦截点击', () => {
    const game = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf-8');
    assert.ok(game.includes('spawn.applySkinDecor(skin);'));
    const skinSource = fs.readFileSync(path.join(ROOT, 'js/skins/snowfall.js'), 'utf-8');
    assert.ok(skinSource.includes("flow: 'down'"));
    const syncStart = spawn.indexOf('exports.syncSnowRain');
    const sync = spawn.slice(syncStart, syncStart + 1200);
    assert.ok(sync.includes("layer.className = 'snow-rain';"));
    assert.ok(sync.includes("flake.className = 'snow-flake';"));
    assert.ok(/const FLAKES = (\d+);/.test(sync));
    const count = Number(sync.match(/const FLAKES = (\d+);/)[1]);
    assert.ok(count >= 8 && count <= 20, `少量雪花，实际 ${count}`);
    assert.ok(css.includes('#game-screen.skin-snowfall .snow-rain'));
    assert.ok(css.includes('#game-screen.skin-snowfall .snow-flake'));
    assert.ok(css.includes('@keyframes snowRainFall'));
    assert.ok(css.includes('translate3d(0, 110vh, 0)'));
    assert.ok(css.includes('pointer-events: none;'));
});

test('落雪漂流：移除文字卡小雪花，保留背景小雪花持续下落', () => {
    assert.ok(!css.includes('#game-screen.skin-snowfall .flying-item .flying-label::before {\n    content: \'❄️\';'));
    assert.ok(!css.includes('#game-screen.skin-snowfall .flying-item .flying-label::before {\n    content: \'❄️\';'.replace(/\n/g, '')));
    assert.ok(!/\.flying-label::before\s*\{[^}]*content:\s*'❄️'/s.test(css.slice(css.indexOf('9. 落雪漂流'), css.indexOf('10. 幽暗森林'))));

    assert.ok(css.includes('--snow-field-a:'), 'small random snowflakes A');
    assert.ok(css.includes('--snow-field-b:'), 'small random snowflakes B');
    assert.ok(css.includes('snowfallDriftNear'));
    assert.ok(css.includes('snowfallDriftFar'));
    assert.ok(css.includes('snowfallDriftStage'));
    assert.ok(css.includes('animation: snowfallDriftNear 12s linear infinite;'));
    assert.ok(css.includes('animation: snowfallDriftFar 20s linear infinite;'));
    assert.ok(css.includes('animation: snowfallDriftStage 16s linear infinite;'));
});
