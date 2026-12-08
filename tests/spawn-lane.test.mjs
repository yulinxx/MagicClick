import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(ROOT, 'js/spawn.js'), 'utf-8');

function extractFunction(name) {
    const start = source.indexOf(`function ${name}`);
    if (start < 0) throw new Error(`missing ${name}`);
    const end = source.indexOf('\n        /**', start);
    return source.slice(start, end > start ? end : start + 3000);
}

test('pickLaneY：车道饱和时 round-robin + least-used，不永远回退到最左/第一条', () => {
    const positions = [22, 50, 78];
    const info = { positions, range: 84, lanes: 3, laneStepPct: 28 };
    const refs = [22, 50, 78];   // 三条车道已占用；gapOf(每条车道)=0
    const runtime = { _laneCursor: 0 };
    const body = extractFunction('pickLaneY').replace(/\b_laneCursor\b/g, 'runtime._laneCursor');
    const actual = new Function('lanePositions', 'laneRefs', 'runtime', `${body}; return pickLaneY;`)
        (() => info, () => refs.slice(), runtime);

    const counts = { 22: 0, 50: 0, 78: 0 };
    for (let i = 0; i < 30; i++) {
        const y = actual(8, 92, 73, true);
        counts[y]++;
    }
    assert.deepEqual(counts, { 22: 10, 50: 10, 78: 10 });
});
