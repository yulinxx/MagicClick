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

function classList(...names) {
    const set = new Set(names);
    return {
        contains: name => set.has(name),
        add: name => set.add(name)
    };
}

function queuedBubble({ expired = false, connected = true, clicked = false } = {}) {
    return {
        isConnected: connected,
        classList: classList(...(expired ? ['target-expired'] : []), ...(clicked ? ['already-clicked'] : [])),
        style: { display: 'none', animationPlayState: 'paused' },
        removed: 0,
        remove() { this.removed++; this.isConnected = false; }
    };
}

test('queued expired bubbles are removed instead of revealed translucent', () => {
    const state = { all: () => ({ flyingElements: [] }) };
    const source = extractFunction('isExpiredFlying') + extractFunction('revealQueuedFlying');
    const reveal = new Function('state', `${source}; return revealQueuedFlying;`)(state);
    const expired = queuedBubble({ expired: true });
    state.all().flyingElements.push(expired);

    reveal(expired);

    assert.equal(expired.removed, 1);
    assert.equal(expired.style.display, 'none');
    assert.equal(state.all().flyingElements.length, 0);
});

test('queued current bubbles reveal normally and inactive bubbles stay hidden', () => {
    const state = { all: () => ({ flyingElements: [] }) };
    const source = extractFunction('isExpiredFlying') + extractFunction('revealQueuedFlying');
    const reveal = new Function('state', `${source}; return revealQueuedFlying;`)(state);
    const current = queuedBubble();
    const clicked = queuedBubble({ clicked: true });
    const disconnected = queuedBubble({ connected: false });

    reveal(current);
    reveal(clicked);
    reveal(disconnected);

    assert.equal(current.style.display, '');
    assert.equal(current.style.animationPlayState, '');
    assert.equal(current.removed, 0);
    assert.equal(clicked.style.display, 'none');
    assert.equal(disconnected.removed, 0);
});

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
