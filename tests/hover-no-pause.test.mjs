/**
 * 悬停行为回归：鼠标放在气泡上时「只是速度变慢」——不改时长、不暂停、
 * 不旋转、不放大、不改透明度，也不插入任何 hover 过渡动画。
 *
 * 历史 bug：
 * 1) .flying-item:hover 曾写 animation-play-state: paused / scale: 1.12 /
 *    opacity transition，让泡泡定住或在光标下"蹦一下"；
 * 2) spawn.js 曾绑 mouseenter/mouseleave 改 animation-duration 为 20%，
 *    带负 delay 的泡泡会跳到动画终点（看起来像消失）。
 *
 * 现在统一走 updatePointer → playbackRate：鼠标移动那一刻捕获唯一一个泡泡，
 * 速率降到 PROXIMITY_ASSIST.minRate（0.7，慢 30%），离开范围还原；
 * 鼠标静止后飘进来的泡泡不会被捕获。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kidsCss = fs.readFileSync(path.join(ROOT, 'style-kids.css'), 'utf8');
const baseCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const configSrc = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
const spawnSrc = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf8');

test('飞行物 hover 不写任何样式：只变速度，不变几何也不插过渡动画', () => {
    assert.doesNotMatch(kidsCss, /\.flying-item\s*:hover\s*\{/);
    assert.doesNotMatch(baseCss, /\.flying-item\s*:hover\s*\{/);
    assert.doesNotMatch(kidsCss, /kidsEmojiWiggle/);
    assert.doesNotMatch(kidsCss, /\.flying-item:hover \.flying-emoji/);
});

test('悬停减速 = 慢 30%（minRate 0.7），且在 0~1 之间不会停住', () => {
    const block = configSrc.slice(configSrc.indexOf('exports.PROXIMITY_ASSIST'));
    const m = block.match(/minRate\s*:\s*([\d.]+)/);
    assert.ok(m, 'PROXIMITY_ASSIST.minRate 存在');
    assert.equal(Number(m[1]), 0.7, '0.7 = 比原速慢 30%');
});

test('不再用 mouseenter 改 animation-duration：那是泡泡"碰一下就消失"的根因', () => {
    assert.doesNotMatch(spawnSrc, /addEventListener\(['"]mouseenter['"]/);
    assert.doesNotMatch(spawnSrc, /addEventListener\(['"]mouseleave['"]/);
    assert.doesNotMatch(spawnSrc, /origAnimationDuration/);
    assert.doesNotMatch(spawnSrc, /slowedDur/);
});

test('只有鼠标移动才捕获一个泡泡：锁在 updatePointer 里更新，clearPointer 时释放', () => {
    assert.match(spawnSrc, /let _proxLockedEl = null/, '存在唯一泡泡锁');
    const update = spawnSrc.slice(
        spawnSrc.indexOf('exports.updatePointer'),
        spawnSrc.indexOf('exports.clearPointer')
    );
    assert.match(update, /_proxLockedEl = pickBubbleAt\(/, '鼠标移动时重新捕获');
    const clear = spawnSrc.slice(
        spawnSrc.indexOf('exports.clearPointer'),
        spawnSrc.indexOf('exports.applySpeedToFlying')
    );
    assert.match(clear, /_proxLockedEl = null/, '离开舞台释放锁');
});

test('目标速率只作用于被锁定的泡泡：其余一律 1（含后飘进来的）', () => {
    const fn = spawnSrc.slice(
        spawnSrc.indexOf('function targetProximityRate'),
        spawnSrc.indexOf('function applyComposedRate')
    );
    assert.match(fn, /el !== _proxLockedEl\) return 1/, '非锁定泡泡恒为原速');
    assert.match(fn, /return PROX_HOVER_RATE/, '锁定泡泡套用 PROX.minRate 速率');
    assert.match(fn, /_proxLockedEl = null;\s*\n\s*return 1/, '飞出矩形立即释放并还原');
    assert.match(spawnSrc, /applyComposedRate\(el\)/, '速率写入 Web Animations playbackRate');
    assert.doesNotMatch(fn, /PROX_RADIUS|PROX_TOUCH_RADIUS/, '不再有半径缓冲区批量减速');
});
