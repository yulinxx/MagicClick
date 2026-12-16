/**
 * 手机竖屏 · 动态玩法密度控制回归测试。
 *
 * 背景：竖屏只有约 3 条可用列，实测同屏能堆到 7 个飞行物并相互重叠；
 * 低龄孩子既要追移动目标又要从 7 个里辨认，负担过重。
 * 修复只在「手机竖屏 + 动态」收紧；横屏 / 平板 / 静态玩法必须完全不生效。
 *
 * 这里用源码级断言锁住规则，行为链路由 scripts/mobile-e2e.mjs 的真实点击验证。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(ROOT, 'js', 'spawn.js'), 'utf8');

test('竖屏限流：常量与判定函数存在，且明确限定「手机竖屏 + 动态」', () => {
    assert.match(source, /MOBILE_PORTRAIT_LIVE_CAP\s*=\s*4/);
    assert.match(source, /MOBILE_PORTRAIT_BATCH_DECOYS\s*=\s*1/);
    assert.match(source, /function isMobilePortraitDynamic\(\)/);
    // 宽度门槛 600 + 必须竖屏 + 排除静态
    assert.match(source, /window\.innerWidth\s*>\s*600[\s\S]{0,120}isVerticalFlow\(\)/);
    assert.match(source, /state\.get\('playStyle'\)\s*!==\s*'static'/);
});

test('竖屏限流：单发与批量两处都已接线', () => {
    // tick 单发守卫，且必须放在 pickSpawnItem 之后
    assert.match(source, /mobilePortraitHasRoom\(item\)/);
    // 成批补发裁剪
    assert.match(source, /spawnBatchItems\(trimBatchForMobilePortrait\(batch\)\)/);
    assert.match(source, /needed\.concat\([\s\S]*?slice\(0, MOBILE_PORTRAIT_BATCH_DECOYS\)\)/);
});

test('竖屏限流：答案识别必须与判题同口径（繁简归一 + 忽略大小写）', () => {
    assert.match(source, /function isTargetCandidate\(item\)/);
    // 英文题面 Q 与候选 q 必须视为同一个答案，否则答案会被限流挡掉
    assert.match(source, /judge\(displayText\)\.toLowerCase\(\)\s*===\s*judge\(targetText\)\.toLowerCase\(\)/);
    assert.match(source, /item\._isNeed\s*\|\|\s*item\._isAnswer/);
});

test('竖屏限流：候选答案是目标时不受上限约束（保证答案始终可点）', () => {
    const roomFn = source.slice(source.indexOf('function mobilePortraitHasRoom'), source.indexOf('exports.mobilePortraitHasRoom'));
    assert.match(roomFn, /visibleFlyingCount\(\)\s*<\s*MOBILE_PORTRAIT_LIVE_CAP/);
    assert.match(roomFn, /isTargetCandidate\(item\)/);
});

// 用 VM 真正加载 spawn 工厂，验证导出的策略函数在三种视口下的行为
function loadSpawn({ width, height, portrait, playStyle = 'dynamic', visibleCount = 4 }) {
    const exports = {};
    const values = { playStyle, currentTarget: { text: 'Q' } };
    const state = {
        get(k) { return values[k]; },
        all() { return { flyingElements: [] }; }
    };
    const App = {
        register(name, factory) { if (name === 'spawn') factory(exports, App); },
        get(name) {
            if (name === 'utils') return { shuffle: (a) => a };
            if (name === 'config') return { SKINS: [], SPEED_MAP: {} };
            if (name === 'state') return state;
            if (name === 'modes') return {
                getDisplayText: (it) => it.text,
                judgeText: (t) => String(t),
                pickBatch: () => null,
                pickSpawn: () => null
            };
            if (name === 'bubbleMetrics') return { textScale: () => 1 };
            if (name === 'flyingRegistry') return { list: () => [], snapshot: () => [], remove() {}, clear() {} };
            // 临近减速已拆成独立模块；这些用例只验证出生限流，提供空契约即可。
            if (name === 'proximityAssist') return {
                configure() {}, bindClick() {}, start() {}, stop() {}, reset() {},
                updatePointer() {}, clearPointer() {}, applySpeedToFlying() {},
                releaseFor() {}, isPointerLocked: () => false
            };
            if (name === 'layout') return { isPortrait: () => portrait };
            if (name === 'screenProbe') return { visibleItems: () => Array.from({ length: visibleCount }, (_, i) => ({
                dataset: { itemText: 'x' + i }
            })) };
            return null;
        }
    };
    const sandbox = {
        App, window: {
            innerWidth: width, innerHeight: height,
            addEventListener() {}, removeEventListener() {},
            matchMedia: () => ({ matches: false })
        },
        document: { addEventListener() {}, removeEventListener() {} },
        console, Math, JSON, Number, String, Array, Object, Set, Map,
        setTimeout, clearTimeout,
        requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
        ResizeObserver: undefined,
        getComputedStyle: () => ({})
    };
    vm.runInNewContext(source, sandbox);
    return exports;
}

test('行为：手机竖屏达上限时拦干扰项、放行答案（大小写不敏感）', () => {
    const spawn = loadSpawn({ width: 390, height: 844, portrait: true, visibleCount: 4 });
    assert.equal(spawn.isMobilePortraitDynamic(), true);
    assert.equal(spawn.mobilePortraitHasRoom({ text: 'z' }), false, '干扰项被拦');
    assert.equal(spawn.mobilePortraitHasRoom({ text: 'q' }), true, '答案 q 匹配题面 Q，必须放行');
});

test('行为：横屏 / 平板 / 静态玩法完全不生效', () => {
    const landscape = loadSpawn({ width: 844, height: 390, portrait: false, visibleCount: 9 });
    assert.equal(landscape.isMobilePortraitDynamic(), false);
    assert.equal(landscape.mobilePortraitHasRoom({ text: 'z' }), true, '横屏 9 个也不限');

    const tablet = loadSpawn({ width: 820, height: 1180, portrait: true, visibleCount: 9 });
    assert.equal(tablet.isMobilePortraitDynamic(), false, '平板竖屏不参与手机限流');

    const statik = loadSpawn({ width: 390, height: 844, portrait: true, playStyle: 'static' });
    assert.equal(statik.isMobilePortraitDynamic(), false, '静态玩法不参与限流');
});

test('行为：批量裁剪只保留全部正确项 + 1 个干扰', () => {
    const spawn = loadSpawn({ width: 390, height: 844, portrait: true });
    const batch = [
        { text: 'q', _isNeed: true },
        { text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }
    ];
    const out = spawn.trimBatchForMobilePortrait(batch);
    assert.equal(out.length, 2);
    assert.equal(out.filter(x => x._isNeed).length, 1, '正确项不能丢');

    const wide = loadSpawn({ width: 1440, height: 900, portrait: false });
    assert.equal(wide.trimBatchForMobilePortrait(batch).length, batch.length, '桌面原样返回');
});
