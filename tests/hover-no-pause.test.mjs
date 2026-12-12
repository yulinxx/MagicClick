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
 * 速率降到 PROXIMITY_ASSIST.minRate（0.3，原速的 30%），离开范围还原；
 * 鼠标静止后飘进来的泡泡不会被捕获。
 *
 * 另一个历史 bug 是拼句当前字的墙钟回收：减速后动画实际进度落后于定时器，
 * 回调仍把 currentTime 强制改回 12%，泡泡会突然跳回靠近起点的下方。
 * 因此悬停过的当前字不再执行强制回卷，等自然结束后走既有缺场补批。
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

test('悬停速率 = 原速的 30%（minRate 0.3），且不会停住', () => {
    const block = configSrc.slice(configSrc.indexOf('exports.PROXIMITY_ASSIST'));
    const m = block.match(/minRate\s*:\s*([\d.]+)/);
    assert.ok(m, 'PROXIMITY_ASSIST.minRate 存在');
    assert.equal(Number(m[1]), 0.3, '0.3 = 原速的 30%');
    assert.doesNotMatch(block, /easeTauMs/, '速率直接切换，不做额外缓动');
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
    assert.match(update, /_hoverAssistUsed = true/, '记录该元素曾使用悬停减速');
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
    assert.match(spawnSrc, /function isPointerLocked\(el\)[\s\S]*?el === _proxLockedEl/, '通过唯一锁判断当前泡泡');
    assert.match(fn, /if \(!isPointerLocked\(el\)\) return 1/, '非锁定泡泡恒为原速');
    assert.match(fn, /return PROX_HOVER_RATE/, '锁定泡泡套用 PROX.minRate 速率');
    assert.match(fn, /_proxLockedEl = null;\s*\n\s*return 1/, '飞出矩形立即释放并还原');
    assert.match(spawnSrc, /applyComposedRate\(el\)/, '速率写入 Web Animations playbackRate');
    assert.doesNotMatch(fn, /PROX_RADIUS|PROX_TOUCH_RADIUS/, '不再有半径缓冲区批量减速');
});

function loadNeedRecycle({ progress, hovered }) {
    const start = spawnSrc.indexOf('function scheduleNeedRecycle');
    const end = spawnSrc.indexOf('function flyingBounds', start);
    assert.ok(start >= 0 && end > start, 'must find need recycle scheduler');
    let callback;
    let currentTime = progress * 10000;
    const animation = {
        get currentTime() { return currentTime; },
        set currentTime(value) { currentTime = value; },
        effect: { getTiming: () => ({ duration: 10000 }) },
        pause() {},
        play() {}
    };
    const el = {
        isConnected: true,
        _hoverAssistUsed: hovered,
        classList: { contains: () => false },
        getAnimations: () => [animation]
    };
    const state = {
        get(key) {
            if (key === 'gameActive') return true;
            if (key === 'paused') return false;
            if (key === 'currentMode') return 'build';
            if (key === 'phraseChars') return ['A'];
            if (key === 'phraseNextIdx') return 0;
            return undefined;
        }
    };
    const scheduleNeedRecycle = new Function(
        'el', 'displayText', 'bornProgress', 'duration', 'setTimeout',
        'state', 'isExpiredFlying',
        'NEED_RECYCLE_AT', 'NEED_RECYCLE_RESET_AT',
        `${spawnSrc.slice(start, end)}; return scheduleNeedRecycle;`
    )(
        el, 'A', 0, 10,
        fn => { callback = fn; return 1; },
        state, () => false,
        0.65, 0.12
    );
    scheduleNeedRecycle(el, 'A', 0, 10);
    callback();
    return {
        el,
        animation,
        initialTime: progress * 10000,
        get currentTime() { return currentTime; }
    };
}

test('悬停过的当前字即使提前收到墙钟回收，也不回卷 currentTime', () => {
    const recycle = loadNeedRecycle({ progress: 0.34, hovered: true });
    assert.equal(recycle.currentTime, recycle.initialTime, '不能修改动画进度');
});

test('悬停过的当前字到 65% 后不回卷，鼠标离开后也不会补跳', () => {
    const recycle = loadNeedRecycle({ progress: 0.66, hovered: true });
    assert.equal(recycle.currentTime, 6600, '不得从 66% 跳回 12%');
    assert.equal(recycle.el._needRecycleTimer, null);
});

test('未悬停的当前字保留原有 65% → 12% 回收行为', () => {
    const recycle = loadNeedRecycle({ progress: 0.66, hovered: false });
    assert.equal(recycle.currentTime, 1200, '未悬停时仍按原设计回收');
});

test('animationend 对悬停过的当前字不回卷、不计漏点，并通过统一路径移除', () => {
    const start = spawnSrc.indexOf("flying.addEventListener('animationend'");
    const end = spawnSrc.indexOf('// 正确 token 启动回收', start);
    const block = spawnSrc.slice(start, end);
    const arrowStart = block.indexOf('(event) =>');
    const close = block.lastIndexOf('});');
    assert.ok(arrowStart >= 0 && close > arrowStart, 'must extract animationend callback');
    let missed = 0;
    let removed = 0;
    let currentTime = 4550;
    const list = [];
    const classList = { contains: () => false };
    const flying = {
        classList,
        _hoverAssistUsed: true,
        dataset: { itemText: '我' },
        getAnimations: () => [{
            get currentTime() { return currentTime; },
            set currentTime(value) { currentTime = value; },
            effect: { getTiming: () => ({ duration: 5000 }) },
            pause() { throw new Error('must not pause/reset hovered bubble'); },
            play() {}
        }],
        parentNode: { removeChild: () => { removed++; } }
    };
    list.push(flying);
    const state = {
        all: () => ({ flyingElements: list }),
        get(key) {
            if (key === 'phraseChars') return ['我'];
            if (key === 'phraseNextIdx') return 0;
            if (key === 'currentMode') return 'build';
            if (key === 'gameActive') return true;
            if (key === 'paused') return false;
            return undefined;
        }
    };
    const run = new Function(
        'flying', 'item', 'displayText', 'durSec', 'state', '_proxLockedEl',
        'respawnSnowfallNeed', 'scheduleNeedRecycle', 'getGame', 'isExpiredFlying',
        'NEED_RECYCLE_RESET_AT',
        `return ${block.slice(arrowStart, close + 1)};`
    );
    const handler = run(
        flying, { _isNeed: true }, '我', 5, state, flying,
        () => { throw new Error('snowfall respawn must not run for flow-up'); },
        () => { throw new Error('hovered bubble must not recycle'); },
        () => ({ handleFlyingMissed: () => { missed++; } }),
        () => false,
        0.12
    );
    assert.doesNotThrow(() => handler({ target: flying }), '结束回调不得引用不存在的函数或抛异常');
    assert.equal(currentTime, 4550, '不得重置动画进度');
    assert.equal(missed, 0, '当前字的这次交接不计漏点');
    assert.equal(list.length, 0, '必须从 flyingElements 移除');
    assert.equal(removed, 1, '必须从 DOM 移除');
});
