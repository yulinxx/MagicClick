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
 * 现在统一走逐帧判定 → playbackRate：指针压在哪个泡泡上（含 hoverPad 缓冲），
 * 就把那一个泡泡的速率降到 PROXIMITY_ASSIST.minRate（0.3，原速的 30%），
 * 离开 leavePad 释放区后立即还原；同一时刻只减速一个泡泡，不依赖 mousemove，
 * 鼠标静止时飘到指针下的泡泡同样会减速。滞回缓冲避免慢速泡泡刚挪出一点就脱锁、
 * 速度反复跳变造成"来回晃动"。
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
// 临近减速已从 spawn.js 拆到独立模块：测试按"运行时合并视图"检查同一套行为。
const spawnSrc = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(ROOT, 'js', 'proximity-assist.mjs'), 'utf8');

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

test('updatePointer 只记录坐标：逐帧判定捕获，clearPointer 立即释放并还原', () => {
    assert.match(spawnSrc, /let _proxLockedEl = null/, '存在唯一泡泡锁');
    const update = spawnSrc.slice(
        spawnSrc.indexOf('exports.updatePointer'),
        spawnSrc.indexOf('exports.clearPointer')
    );
    assert.doesNotMatch(update, /pickBubbleAt|_proxLockedEl\s*=/, 'mousemove 里不直接锁定泡泡');
    assert.match(update, /_pointer\.x = x[\s\S]*?_pointer\.active = true/, '只记录指针位置与激活状态');
    const clear = spawnSrc.slice(
        spawnSrc.indexOf('exports.clearPointer'),
        spawnSrc.indexOf('exports.applySpeedToFlying')
    );
    assert.match(clear, /_pointer\.active = false/, '离开舞台时停用指针');
    assert.match(clear, /releaseProximityLock\(\)/, '离开舞台立即释放锁定');
    const release = spawnSrc.slice(
        spawnSrc.indexOf('function releaseProximityLock'),
        spawnSrc.indexOf('exports.applySpeedToFlying')
    );
    assert.match(release, /_proxLockedEl = null/, '释放唯一锁');
    assert.match(release, /_proxRate = 1/, '还原为基准速率');
    assert.match(release, /applyComposedRate\(prev\)/, '把原速写回动画');
});

test('悬停判定带滞回：压在泡泡上减速到 30%，离开范围恢复，同一时刻只减速一个', () => {
    const start = spawnSrc.indexOf('function pointInsideBubble');
    const end = spawnSrc.indexOf('/** 组合基准速率', start);
    assert.ok(start >= 0 && end > start, 'must find hover resolution block');
    const block = spawnSrc.slice(start, end);
    assert.match(block, /hoverPad|PROX_ENTER_PAD/, '进入判定使用 hoverPad');
    assert.match(block, /PROX_LEAVE_PAD/, '释放判定使用更大的 leavePad 形成滞回');
    assert.match(block, /if \(!isPointerLocked\(el\)\) return 1/, '非锁定泡泡恒为原速');
    assert.match(block, /return PROX_HOVER_RATE/, '锁定泡泡套用 minRate 速率');
    assert.match(block, /pickBubbleAt\(x, y, PROX_ENTER_PAD\)/, '指针下的泡泡即时捕获');
    assert.doesNotMatch(block, /PROX_RADIUS|PROX_TOUCH_RADIUS/, '不再有半径缓冲区批量减速');

    const makeEl = (name, rect, extra = {}) => ({
        name,
        isConnected: true,
        dataset: extra.isNeed ? { isNeed: 'true' } : {},
        classList: { contains: c => !!(extra.classes && extra.classes.includes(c)) },
        getBoundingClientRect: () => ({ left: rect[0], top: rect[1], right: rect[2], bottom: rect[3], width: rect[2] - rect[0], height: rect[3] - rect[1] }),
        querySelector: () => null
    });
    const els = [
        makeEl('A', [100, 100, 200, 160]),
        makeEl('B', [400, 100, 500, 160], { isNeed: true })
    ];
    const flyingRegistry = { list: () => els };
    // resolveHoverLock 读取闭包里的 _pointer / _proxLockedEl：通过参数注入同名变量
    const harness = new Function(
        'state', 'flyingRegistry', 'isExpiredFlying', 'PROX_HOVER_RATE', 'PROX_ENTER_PAD', 'PROX_LEAVE_PAD', 'exports',
        `let _pointer = { x: 0, y: 0, active: false }; let _proxLockedEl = null;
         function visibleRect(el) { return el.getBoundingClientRect(); }
         ${block};
         return {
             pointer: v => { _pointer = v; },
             locked: () => _proxLockedEl,
             lock: el => { _proxLockedEl = el; },
             resolveHoverLock, targetProximityRate
         };`
    );
    const h = harness(null, flyingRegistry, () => false, 0.3, 10, 32, {});

    // 1) 指针静止压在 A 上：A 减速，B 保持原速
    h.pointer({ x: 150, y: 130, active: true });
    h.lock(h.resolveHoverLock());
    assert.equal(h.locked()?.name, 'A', '压在 A 上应锁定 A');
    assert.equal(h.targetProximityRate(els[0]), 0.3, 'A 减速到原速 30%');
    assert.equal(h.targetProximityRate(els[1]), 1, 'B 保持原速');

    // 2) 指针稍移出 A 的精确矩形（但在 leavePad 滞回区内）：仍保持 A，不抖动
    h.pointer({ x: 215, y: 130, active: true });
    h.lock(h.resolveHoverLock());
    assert.equal(h.locked()?.name, 'A', '滞回区内保持锁定，避免速度来回跳');

    // 3) 指针离开释放区：立即恢复原速
    h.pointer({ x: 260, y: 130, active: true });
    h.lock(h.resolveHoverLock());
    assert.equal(h.locked(), null, '离开范围释放');
    assert.equal(h.targetProximityRate(els[0]), 1, 'A 恢复原速');

    // 4) 鼠标静止，泡泡自己飘到指针下：同样被捕获并减速（不依赖 mousemove）
    h.pointer({ x: 450, y: 130, active: true });
    assert.equal(h.resolveHoverLock()?.name, 'B', '静止指针下飘入的泡泡也会被捕获');

    // 5) 离开舞台：停用指针后不捕获任何泡泡
    h.pointer({ x: 450, y: 130, active: false });
    assert.equal(h.resolveHoverLock(), null, '指针停用后不捕获');
});

test('取飞行动画时排除 CSS 过渡：避免减速写到过渡上、泡泡仍全速', () => {
    const start = spawnSrc.indexOf('function pickFlightAnimation');
    const end = spawnSrc.indexOf('function setAnimationRate', start);
    assert.ok(start >= 0 && end > start, 'must find flight animation picker');
    const fn = new Function(`${spawnSrc.slice(start, end)}; return pickFlightAnimation;`)();
    const flight = { playState: 'running', effect: { getComputedTiming: () => ({ duration: 10000 }) } };
    const fade = { playState: 'running', transitionProperty: 'opacity', effect: { getComputedTiming: () => ({ duration: 550 }) } };
    const el = { getAnimations: () => [fade, flight] };
    assert.equal(fn(el), flight, '必须选中飞行动画而不是排在前面的过渡');
    const el2 = { getAnimations: () => [fade] };
    assert.equal(fn(el2), null, '只有过渡时不误选');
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
            return undefined;
        }
    };
    const scheduleNeedRecycle = new Function(
        'el', 'displayText', 'bornProgress', 'duration', 'setTimeout',
        'state', 'isExpiredFlying', 'App',
        'NEED_RECYCLE_AT', 'NEED_RECYCLE_RESET_AT',
        `${spawnSrc.slice(start, end)}; return scheduleNeedRecycle;`
    )(
        el, 'A', 0, 10,
        fn => { callback = fn; return 1; },
        state, () => false,
        { get: () => ({ currentToken: () => 'A' }) },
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
            if (key === 'currentMode') return 'build';
            if (key === 'gameActive') return true;
            if (key === 'paused') return false;
            return undefined;
        }
    };
    const flyingRegistry = {
        list: () => list,
        remove: el => { const idx = list.indexOf(el); if (idx >= 0) list.splice(idx, 1); }
    };
    const run = new Function(
        'flying', 'item', 'displayText', 'durSec', 'state', 'clearProximityLockFor', 'flyingRegistry',
        'respawnSnowfallNeed', 'scheduleNeedRecycle', 'getGame', 'isExpiredFlying', 'App',
        'NEED_RECYCLE_RESET_AT',
        `return ${block.slice(arrowStart, close + 1)};`
    );
    const handler = run(
        flying, { _isNeed: true }, '我', 5, state, () => {}, flyingRegistry,
        () => { throw new Error('snowfall respawn must not run for flow-up'); },
        () => { throw new Error('hovered bubble must not recycle'); },
        () => ({ handleFlyingMissed: () => { missed++; } }),
        () => false,
        { get: () => ({ currentToken: () => '我' }) },
        0.12
    );
    assert.doesNotThrow(() => handler({ target: flying }), '结束回调不得引用不存在的函数或抛异常');
    assert.equal(currentTime, 4550, '不得重置动画进度');
    assert.equal(missed, 0, '当前字的这次交接不计漏点');
    assert.equal(list.length, 0, '必须从 flyingElements 移除');
    assert.equal(removed, 1, '必须从 DOM 移除');
});
