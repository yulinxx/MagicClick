/**
 * 悬停行为回归：鼠标放在气泡上时必须「慢速前行」，不能停住或旋转。
 *
 * 历史 bug：
 * 1) style-kids.css 的 .flying-item:hover 曾写了 animation-play-state: paused，
 *    让泡泡定住并歪头；
 * 2) spawn.js 曾给每个泡泡绑 mouseenter/mouseleave，直接把 animation-duration
 *    改成 20%。带负 animation-delay 出场的泡泡会因此跳到动画终点——看起来
 *    就像"鼠标一碰泡泡就消失"。
 *
 * 现在悬停减速统一走 updatePointer → playbackRate：
 *   - 只在鼠标真正移动那一刻捕获光标下的唯一泡泡；
 *   - 速率降到 0.7（慢 30%），移出范围平滑还原；
 *   - 鼠标静止后飘进来的泡泡不会被捕获，绝不影响第二个泡泡。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kidsCss = fs.readFileSync(path.join(ROOT, 'style-kids.css'), 'utf8');
const configSrc = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
const spawnSrc = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf8');

/** 取 .flying-item:hover 这个规则块（到下一个 } 为止） */
function hoverBlock() {
    const i = kidsCss.indexOf('.flying-item:hover {');
    assert.ok(i >= 0, '存在 .flying-item:hover 规则');
    return kidsCss.slice(i, kidsCss.indexOf('}', i));
}

test('悬停不暂停动画：hover 规则里不能有 animation-play-state: paused', () => {
    const block = hoverBlock();
    assert.doesNotMatch(block, /animation-play-state\s*:\s*paused/);
    // 全文件也不该有针对飞行 hover 的暂停（游戏暂停态那条是全局 #game-screen.game-paused，允许）
    assert.doesNotMatch(kidsCss, /\.flying-item:hover[\s\S]{0,200}animation-play-state\s*:\s*paused/);
});

test('悬停不旋转：hover 规则与 emoji 都不带 rotate / wiggle', () => {
    const block = hoverBlock();
    assert.doesNotMatch(block, /rotate\s*:/);
    assert.doesNotMatch(kidsCss, /\.flying-item:hover \.flying-emoji/);
    assert.doesNotMatch(kidsCss, /kidsEmojiWiggle/);
});

test('悬停仍保留可点反馈：scale 放大 + 发光', () => {
    const block = hoverBlock();
    assert.match(block, /scale\s*:\s*1\.\d+/);
    assert.match(block, /filter\s*:\s*drop-shadow/);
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
    assert.match(fn, /return PROX_HOVER_RATE/, '锁定泡泡套用 0.7 速率');
    assert.match(fn, /_proxLockedEl = null;\s*\n\s*return 1/, '飞出矩形立即释放并还原');
    assert.match(spawnSrc, /applyComposedRate\(el\)/, '速率写入 Web Animations playbackRate');
    assert.doesNotMatch(fn, /PROX_RADIUS|PROX_TOUCH_RADIUS/, '不再有半径缓冲区批量减速');
});
