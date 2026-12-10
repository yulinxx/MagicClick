/**
 * 悬停行为回归：鼠标放在气泡上时必须「慢速前行」，不能停住或旋转。
 *
 * 历史 bug：style-kids.css 的 `.flying-item:hover` 写了
 *   animation-play-state: paused（盖掉 JS 临近减速）+ rotate: 6deg + emoji wiggle。
 * 结果泡泡一悬停就定住并歪头，既不像"慢速前行"，也让孩子误以为目标在躲。
 *
 * 现在 hover 只保留 scale 放大 + 发光；减速交给 spawn.js 既有的临近减速
 * （光标在矩形内 → playbackRate 平滑降到 PROX_MIN_RATE=0.35，仍在移动）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kidsCss = fs.readFileSync(path.join(ROOT, 'style-kids.css'), 'utf8');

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

test('慢速前行由既有临近减速负责，且最低速率 > 0（不会停）', () => {
    const config = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
    const m = config.match(/minRate\s*:\s*([\d.]+)/);
    assert.ok(m, 'PROXIMITY_ASSIST.minRate 存在');
    const minRate = Number(m[1]);
    assert.ok(minRate > 0 && minRate < 1, `minRate=${minRate} 应在 (0,1)：比常态慢但不停`);

    const spawn = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf8');
    assert.match(spawn, /if \(insideX && insideY\) return PROX_MIN_RATE/, '光标在气泡内直接套用最低速率');
    assert.match(spawn, /applyComposedRate\(el\)/, '速率写入 Web Animations playbackRate');
});
