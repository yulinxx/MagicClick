import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadLayout() {
    const app = { register(name, factory) { this.factory = factory; } };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/layout.js'), 'utf8'), { App: app, console });
    const exports = {};
    app.factory(exports);
    return exports;
}

const layout = loadLayout();
const viewport = { left: 0, top: 0, width: 390, height: 844 };

function projectedInside(source, viewport, pop, margin = 4) {
    const projected = layout.scaledRect(source, pop.scale);
    projected.left += pop.translateX;
    projected.right += pop.translateX;
    projected.top += pop.translateY;
    projected.bottom += pop.translateY;
    return projected.left >= viewport.left + margin - 0.01
        && projected.right <= viewport.width - margin + 0.01
        && projected.top >= viewport.top + margin - 0.01
        && projected.bottom <= viewport.height - margin + 0.01;
}

test('clampRectToViewport：左右 / 上下越界返回最小位移；放不下居中', () => {
    assert.deepEqual(
        layout.clampRectToViewport({ left: -8, top: 12, width: 40, height: 30 }, viewport, 4).dx,
        12,
    );
    const right = layout.clampRectToViewport({ left: 360, top: 12, width: 40, height: 30 }, viewport, 4);
    assert.ok(right.dx < 0);
    assert.ok(right.rect.right <= viewport.width - 4 + 0.01);
    const tooWide = layout.clampRectToViewport({ left: 100, top: 12, width: 500, height: 30 }, viewport, 4);
    assert.ok(Math.abs(tooWide.rect.left + tooWide.rect.width / 2 - viewport.width / 2) < 0.01);
});

test('computePopFit：左 / 右 / 上 / 下边缘点击放大都夹回屏幕', () => {
    const sources = [
        { left: 4, top: 300, width: 60, height: 60 },
        { left: viewport.width - 64, top: 300, width: 60, height: 60 },
        { left: 160, top: 4, width: 60, height: 60 },
        { left: 160, top: viewport.height - 64, width: 60, height: 60 },
        { left: 0, top: 300, width: 60, height: 60 },
        { left: viewport.width - 30, top: 300, width: 60, height: 60 },
    ];
    for (const source of sources) {
        const pop = layout.computePopFit(source, viewport, 1.35, 4);
        assert.ok(pop.scale > 0 && pop.scale <= 1.35);
        assert.ok(projectedInside(source, viewport, pop), JSON.stringify({ source, pop }));
    }
});

test('computePopFit：空间不足时适度降低放大倍数；大卡片也不出屏', () => {
    const source = { left: 10, top: 200, width: viewport.width - 20, height: 120 };
    const pop = layout.computePopFit(source, viewport, 1.35, 4);
    assert.ok(pop.scale < 1.35);
    assert.ok(projectedInside(source, viewport, pop));
});

test('chooseGrid：共享网格保持最大安全格，不给静态 / 有序页各写一套', () => {
    assert.deepEqual(
        { ...layout.chooseGrid(4, 300, 400) },
        { cols: 2, rows: 2, cellW: 150, cellH: 200, score: 150 },
    );
    const plan = layout.chooseGrid(6, 390, 500);
    assert.equal(plan.cols * plan.rows >= 6, true);
    assert.equal(layout.gridPositions(4, 0, 0, 300, 400, layout.chooseGrid(4, 300, 400)).length, 4);
});

test('symmetricCount：补齐整齐矩阵，不改变已对称数量，并遵守上下限', () => {
    assert.equal(layout.symmetricCount(4, 4, 12), 4);
    assert.equal(layout.symmetricCount(5, 4, 12), 6);
    assert.equal(layout.symmetricCount(7, 4, 12), 8);
    assert.equal(layout.symmetricCount(8, 4, 12), 8);
    assert.equal(layout.symmetricCount(9, 4, 12), 9);
    assert.equal(layout.symmetricCount(10, 4, 12), 10); // 2 × 5 完整矩阵
    assert.equal(layout.symmetricCount(11, 4, 12), 12);
    assert.equal(layout.symmetricCount(12, 4, 12), 12);
    assert.equal(layout.symmetricCount(1, 4, 12), 4);
    assert.equal(layout.symmetricCount(99, 4, 12), 12);
});
