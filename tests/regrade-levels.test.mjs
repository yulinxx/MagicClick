// Task 1 scaffolding: B+ per-level regrading baseline + no-shrink policy guards.
// Pure in-memory fixtures only; shipped repo data is read, never modified.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
    EXEMPT_TOPICS,
    NON_EXEMPT_TOPICS,
    BPLUS_MINIMA,
    CURRENT_BASELINE,
    HIGHEST_NAME,
    GRADE_CEILING,
    ACCUMULATIVE_TOPICS,
    INDEPENDENT_TOPICS,
    createBaseline,
    snapshot,
    validateNoShrink,
    validateExemptions,
    validateCounts,
    // Task 2: item identity + safe pure transformations + per-level diff report.
    itemKey,
    itemText,
    levelName,
    reverseKey,
    poemKey,
    dialogueKey,
    moveItem,
    replaceItem,
    addVerified,
    removeNet,
    applyMoveUp,
    applyMoveDown,
    applyReplace,
    applyAdd,
    applyRemoveNet,
    makeDiffReport,
    makeTopicDiffReport,
} = require('../scripts/lib/level-regrade.cjs');

const SHIPPED_TOPIC_IDS = [
    // zh (10 shipped)
    'zh-chars',
    'zh-words',
    'zh-antonyms',
    'zh-synonyms',
    'zh-idioms',
    'zh-phrases',
    'zh-poems',
    'zh-pinyin',
    'zh-numbers',
    'zh-word-pairs',
    // en (6 shipped)
    'en-alphabet',
    'en-words',
    'en-common',
    'en-sentences',
    'en-word-pairs',
    'en-dialogues',
];

const NON_EXEMPT_ZH = [
    'zh-chars',
    'zh-words',
    'zh-antonyms',
    'zh-synonyms',
    'zh-idioms',
    'zh-phrases',
    'zh-poems',
    'zh-word-pairs',
];

const NON_EXEMPT_EN = [
    'en-words',
    'en-sentences',
    'en-word-pairs',
    'en-dialogues',
    'en-common',
];

const REQUIRED_EXEMPT = [
    'zh-pinyin',
    'en-alphabet',
    'zh-numbers',
    'zh-math',
    'zh-math-mul',
    'zh-math-daily',
    'zh-math-review',
];

const REQUIRED_ACCUMULATIVE = [
    'zh-chars',
    'zh-words',
    'zh-antonyms',
    'zh-synonyms',
    'zh-idioms',
    'zh-phrases',
    'zh-poems',
    'en-common',
];

const REQUIRED_INDEPENDENT = [
    'zh-word-pairs',
    'en-words',
    'en-sentences',
    'en-word-pairs',
    'en-dialogues',
];

function findTopic(manifest, id) {
    for (const lang of Object.values(manifest.languages || {})) {
        for (const topic of Object.values(lang.topics || {})) {
            if (topic.id === id) return topic;
        }
    }
    return null;
}

function clone(value) {
    return structuredClone(value);
}

function cloneBaseline() {
    return clone(createBaseline(ROOT));
}

function fileKey(repoDataRelativeFile) {
    const p = String(repoDataRelativeFile).replace(/\\/g, '/').replace(/^\.\//, '');
    if (p.startsWith('data/')) return p;
    return `data/${p.replace(/^\/+/, '')}`;
}

test('policy constants: scope, B+ table, highest name, grade ceiling', () => {
    assert.equal(HIGHEST_NAME, '探索');
    assert.equal(GRADE_CEILING, '高中');

    // Non-exempt scope: exactly zh + en verified content topics; exemptions + math removed.
    assert.deepEqual([...NON_EXEMPT_TOPICS].sort(), [...NON_EXEMPT_ZH, ...NON_EXEMPT_EN].sort());
    assert.ok(NON_EXEMPT_TOPICS.includes('zh-synonyms'), 'hidden zh-synonyms is in scope');
    assert.ok(NON_EXEMPT_TOPICS.includes('en-common'), 'hidden en-common is in scope');

    for (const exempt of ['zh-pinyin', 'en-alphabet', 'zh-numbers', ...REQUIRED_EXEMPT]) {
        assert.ok(EXEMPT_TOPICS.includes(exempt), `EXEMPT_TOPICS contains ${exempt}`);
        assert.ok(!NON_EXEMPT_TOPICS.includes(exempt), `NON_EXEMPT_TOPICS excludes ${exempt}`);
    }
    for (const id of NON_EXEMPT_TOPICS) {
        assert.ok(!id.startsWith('zh-math'), `no zh-math* in scope: ${id}`);
        assert.ok(!id.startsWith('en-math'), `no en-math* in scope: ${id}`);
        assert.ok(!/number|digit|letter|multiplication-table|九九乘法表/i.test(id), `no number/digit/letter/multiplication table in scope: ${id}`);
    }
    assert.ok(!NON_EXEMPT_TOPICS.includes('zh-pinyin'));
    assert.ok(!NON_EXEMPT_TOPICS.includes('en-alphabet'));
    assert.ok(!NON_EXEMPT_TOPICS.includes('zh-numbers'));

    // Accepted Round4 B+ per-level numeric table, verbatim.
    assert.deepEqual(BPLUS_MINIMA['zh-idioms'], [50, 90, 120, 150, 180, 210, 240, 270, 290, 320]);
    assert.deepEqual(BPLUS_MINIMA['zh-synonyms'], [50, 90, 120, 150, 180, 210, 240, 270, 290, 320]);
    assert.deepEqual(BPLUS_MINIMA['zh-antonyms'], [50, 90, 120, 150, 180, 210, 240, 270, 290, 320]);
    assert.deepEqual(BPLUS_MINIMA['zh-phrases'], [50, 90, 120, 150, 180, 210, 240, 270, 290, 320]);
    assert.deepEqual(BPLUS_MINIMA['zh-poems'], [12, 18, 24, 30, 36, 42, 48, 54, 60, 72]);
    assert.deepEqual(BPLUS_MINIMA['zh-word-pairs'], [60, 60, 60, 60, 60, 60, 60, 60, 60, 60]);
    assert.deepEqual(BPLUS_MINIMA['en-sentences'], [24, 24, 24, 24, 32, 32, 32, 32, 32, 32]);
    assert.deepEqual(BPLUS_MINIMA['en-word-pairs'], [24, 24, 24, 24, 24, 24, 24, 24, 24, 24]);
    assert.deepEqual(BPLUS_MINIMA['en-dialogues'], [24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24]);
    assert.equal(BPLUS_MINIMA['en-dialogues'].length, 11);
    assert.ok(BPLUS_MINIMA['en-dialogues'].every(n => n === 24));

    assert.deepEqual([...ACCUMULATIVE_TOPICS].sort(), [...REQUIRED_ACCUMULATIVE].sort());
    assert.deepEqual([...INDEPENDENT_TOPICS].sort(), [...REQUIRED_INDEPENDENT].sort());
    assert.deepEqual([...ACCUMULATIVE_TOPICS, ...INDEPENDENT_TOPICS].sort(), [...NON_EXEMPT_TOPICS].sort());
});

test('createBaseline reads actual shipped 16 zh/en topics + per-level count/sliceTo/totalItems', () => {
    const baseline = createBaseline(ROOT);
    assert.ok(baseline.manifest);
    assert.ok(baseline.files);
    assert.ok(baseline.counts);
    assert.ok(baseline.totals);
    assert.ok(baseline.slices);

    assert.deepEqual(Object.keys(baseline.counts).sort(), [...SHIPPED_TOPIC_IDS].sort());
    assert.deepEqual(Object.keys(baseline.totals).sort(), [...SHIPPED_TOPIC_IDS].sort());
    assert.deepEqual(Object.keys(baseline.slices).sort(), [...SHIPPED_TOPIC_IDS].sort());
    assert.equal(Object.keys(baseline.counts).length, 16);

    for (const id of SHIPPED_TOPIC_IDS) {
        const topic = findTopic(baseline.manifest, id);
        assert.ok(topic, `shipped topic ${id}`);
        const levels = topic.levels || [];
        assert.ok(levels.length > 0, `${id} has levels`);

        assert.deepEqual(baseline.counts[id], levels.map(lv => Number(lv.count || 0)), `${id} per-level count`);
        assert.equal(baseline.totals[id], Number(topic.totalItems || 0), `${id} totalItems`);
        assert.deepEqual(
            baseline.slices[id],
            levels.map(lv => (lv.sliceTo == null ? null : Number(lv.sliceTo))),
            `${id} per-level sliceTo`
        );

        for (const lv of levels) {
            assert.ok(Number.isInteger(lv.count), `${id} L${lv.level} integer count`);
            assert.ok(lv.count >= 0, `${id} L${lv.level} non-negative count`);
        }
    }

    assert.equal(findTopic(baseline.manifest, 'en-dialogues').levels.length, 11);
    assert.equal(findTopic(baseline.manifest, 'en-dialogues').totalLevels, 11);
});

test('CURRENT_BASELINE + BPLUS_MINIMA current floors are loaded from immutable frozen fixture, not live regrade state', () => {
    const fixturePath = path.join(ROOT, 'scripts', 'lib', 'level-regrade-baseline.json');
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const requiredIds = [...NON_EXEMPT_TOPICS, ...EXEMPT_TOPICS];
    const preserveTopics = ['zh-chars', 'zh-words', 'en-words', 'en-common'];

    assert.equal(fixture.version, 1);
    assert.equal(fixture.capturedFrom, 'data/manifest.json');
    assert.ok(fixture.note.includes('Immutable Task-1 floor'));
    assert.ok(fixture.note.includes('before any regrade'));

    // Fixture completeness: all shipped + exempt ids; per-level counts/slices match capture; totals present.
    assert.deepEqual([...fixture.captureTopicIds].sort(), [...SHIPPED_TOPIC_IDS].sort());
    assert.equal(fixture.captureTopicIds.length, 16);
    for (const id of requiredIds) {
        assert.ok(Object.prototype.hasOwnProperty.call(fixture.counts, id), `fixture counts.${id}`);
        assert.ok(Object.prototype.hasOwnProperty.call(fixture.slices, id), `fixture slices.${id}`);
        assert.ok(Object.prototype.hasOwnProperty.call(fixture.totals, id), `fixture totals.${id}`);
    }
    for (const id of fixture.captureTopicIds) {
        const levels = fixture.captureLevelCounts[id];
        assert.ok(Number.isInteger(levels) && levels > 0, `${id} capture levels`);
        assert.equal(fixture.counts[id].length, levels, `${id} counts length`);
        assert.equal(fixture.slices[id].length, levels, `${id} slices length`);
        assert.ok(Number.isInteger(fixture.totals[id]) && fixture.totals[id] >= 0, `${id} totals`);
    }

    // CURRENT_BASELINE reads frozen fixture, not currently shipped regraded data.
    for (const id of SHIPPED_TOPIC_IDS) {
        assert.deepEqual(CURRENT_BASELINE.counts[id], fixture.counts[id], `${id} counts from fixture`);
        assert.deepEqual(CURRENT_BASELINE.slices[id], fixture.slices[id], `${id} slices from fixture`);
        assert.equal(CURRENT_BASELINE.totals[id], fixture.totals[id], `${id} totals from fixture`);
    }

    // BPLUS_MINIMA has exactly all NON_EXEMPT_TOPICS keys.
    assert.deepEqual(Object.keys(BPLUS_MINIMA).sort(), [...NON_EXEMPT_TOPICS].sort());

    // Four preserve topics equal frozen fixture arrays, not live currently found / mutated data.
    for (const id of preserveTopics) {
        assert.deepEqual(BPLUS_MINIMA[id], fixture.counts[id], `${id} preserve minima from fixture`);
    }

    // Nested arrays/objects are deeply frozen; callers cannot mutate/corrupt baseline or B+ floors.
    for (const value of [
        CURRENT_BASELINE,
        CURRENT_BASELINE.counts,
        CURRENT_BASELINE.totals,
        CURRENT_BASELINE.slices,
        ...Object.values(CURRENT_BASELINE.counts),
        ...Object.values(CURRENT_BASELINE.slices),
        BPLUS_MINIMA,
        ...Object.values(BPLUS_MINIMA),
    ]) assert.ok(Object.isFrozen(value));

    const originalCount = CURRENT_BASELINE.counts['zh-idioms'][0];
    assert.throws(() => { CURRENT_BASELINE.counts['zh-idioms'][0] = 9999; }, TypeError);
    assert.equal(CURRENT_BASELINE.counts['zh-idioms'][0], originalCount);
    const originalMin = BPLUS_MINIMA['zh-idioms'][0];
    assert.throws(() => { BPLUS_MINIMA['zh-idioms'][0] = 1; }, TypeError);
    assert.equal(BPLUS_MINIMA['zh-idioms'][0], originalMin);
});

test('frozen floor survives simulated legitimate increase without changing CURRENT_BASELINE / BPLUS_MINIMA', () => {
    const before = {
        counts: clone(CURRENT_BASELINE.counts),
        totals: clone(CURRENT_BASELINE.totals),
        slices: clone(CURRENT_BASELINE.slices),
    };
    const after = clone(before);
    after.counts['zh-idioms'][4] += 1;
    after.totals['zh-idioms'] += 1;

    const currentSnapshot = clone(CURRENT_BASELINE.counts);
    const bplusSnapshot = clone(BPLUS_MINIMA);
    const checked = validateNoShrink(before, after);
    assert.equal(checked.ok, true, checked.errors.join('\n'));
    assert.deepEqual(CURRENT_BASELINE.counts, currentSnapshot);
    assert.deepEqual(BPLUS_MINIMA, bplusSnapshot);
});

test('snapshot copies data only + records git status; repo not mutated; no reset', () => {
    const snap = snapshot(ROOT);
    try {
        assert.ok(snap.snapshotDir);
        assert.ok(fs.existsSync(path.join(snap.snapshotDir, 'data', 'manifest.json')));
        assert.ok(fs.existsSync(path.join(snap.snapshotDir, 'data', 'zh')));
        assert.ok(fs.existsSync(path.join(snap.snapshotDir, 'data', 'en')));
        // Byte-identical copy of currently shipped data.
        assert.equal(
            fs.readFileSync(path.join(snap.snapshotDir, 'data', 'manifest.json'), 'utf8'),
            fs.readFileSync(path.join(ROOT, 'data', 'manifest.json'), 'utf8')
        );
        assert.ok(Object.prototype.hasOwnProperty.call(snap, 'gitStatus'));
        assert.equal(typeof snap.gitStatus, 'string');
    } finally {
        fs.rmSync(snap.snapshotDir, { recursive: true, force: true });
    }
});

test('validateNoShrink accepts identical + verified increases, rejects any count/sliceTo/totalItems decrease', () => {
    const before = cloneBaseline();

    // Identity + verified no-shrink progress.
    assert.equal(validateNoShrink(before, clone(before)).ok, true);
    const increased = clone(before);
    increased.counts['zh-idioms'][4] += 1;
    increased.slices['zh-idioms'][4] += 1;
    increased.totals['zh-idioms'] += 1;
    const incResult = validateNoShrink(before, increased);
    assert.equal(incResult.ok, true, incResult.errors.join('\n'));

    // Per-level count shrink.
    {
        const after = clone(before);
        after.counts['zh-idioms'][4] -= 1;
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
        assert.equal(result.valid, false);
        assert.ok(result.errors.length > 0);
        assert.ok(result.violations.some(v => v.topicId === 'zh-idioms' && v.field === 'count' && v.level === 5));
    }

    // Per-level sliceTo shrink.
    {
        const after = clone(before);
        after.slices['zh-idioms'][4] -= 1;
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-idioms' && v.field === 'sliceTo' && v.level === 5));
    }

    // totalItems shrink.
    {
        const after = clone(before);
        after.totals['zh-idioms'] -= 1;
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-idioms' && v.field === 'totalItems'));
    }

    // Exempt topics are included in no-shrink scans too.
    {
        const after = clone(before);
        after.counts['zh-pinyin'][0] -= 1;
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-pinyin' && v.field === 'count'));
    }

    // Missing per-level or topic data cannot silently pass.
    {
        const after = clone(before);
        after.counts['zh-idioms'].pop();
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
    }
    {
        const after = clone(before);
        delete after.counts['en-common'];
        const result = validateNoShrink(before, after);
        assert.equal(result.ok, false);
    }
});

test('validateNoShrink fails closed for undefined / missing / malformed before baseline', () => {
    const after = cloneBaseline();
    const missingCases = [
        undefined,
        null,
        {},
        { counts: {} },
        { counts: null },
        { totals: {} },
        { slices: {} },
        { manifest: {} },
        { manifest: { languages: {} } },
        { languages: {} },
    ];

    for (const before of missingCases) {
        let result;
        assert.doesNotThrow(() => { result = validateNoShrink(before, clone(after)); });
        assert.equal(result.ok, false, `before=${JSON.stringify(before)}`);
        assert.equal(result.valid, false);
        assert.ok(result.violations.length > 0);
        assert.ok(result.errors.length > 0);
    }
});

test('validateNoShrink reads raw manifest before/after too (count/sliceTo/totalItems no shrink)', () => {
    const before = cloneBaseline().manifest;
    const after = clone(before);

    const idioms = findTopic(after, 'zh-idioms');
    idioms.levels[0].count -= 1;
    let result = validateNoShrink(before, after);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.field === 'count'));

    const afterSlice = clone(before);
    findTopic(afterSlice, 'zh-idioms').levels[1].sliceTo -= 1;
    result = validateNoShrink(before, afterSlice);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.field === 'sliceTo'));

    const afterTotal = clone(before);
    findTopic(afterTotal, 'zh-idioms').totalItems -= 1;
    result = validateNoShrink(before, afterTotal);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.field === 'totalItems'));
});

test('validateExemptions verifies recursive JSON value + raw bytes + referenced files for exempt topics', () => {
    const exemptIds = [...REQUIRED_EXEMPT, 'zh-pinyin', 'en-alphabet', 'zh-numbers'];
    const before = cloneBaseline();
    const unchanged = clone(before);
    const okResult = validateExemptions(before, unchanged, exemptIds);
    assert.equal(okResult.ok, true, okResult.errors.join('\n'));

    // Exempt topic metadata changed recursively.
    {
        const after = clone(before);
        const topic = findTopic(after.manifest, 'zh-pinyin');
        topic.label = 'CHANGED';
        const result = validateExemptions(before, after, ['zh-pinyin']);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-pinyin'));
    }

    const pinyinTopic = findTopic(before.manifest, 'zh-pinyin');
    const pinyinLevel = pinyinTopic.levels[0];
    const key = fileKey(pinyinLevel.file);
    assert.ok(before.files[key], `baseline has ${key}`);

    // Raw byte change only, parsed JSON value unchanged.
    {
        const after = clone(before);
        after.files[key].raw = `${after.files[key].raw}\n`;
        const result = validateExemptions(before, after, ['zh-pinyin']);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-pinyin' && v.file === key));
    }

    // Recursive JSON value change only, raw bytes unchanged.
    {
        const after = clone(before);
        after.files[key].value.items[0].words[0].text = 'CHANGED';
        const result = validateExemptions(before, after, ['zh-pinyin']);
        assert.equal(result.ok, false);
        assert.ok(result.violations.some(v => v.topicId === 'zh-pinyin' && v.file === key));
    }

    // Referenced file missing.
    {
        const after = clone(before);
        delete after.files[key];
        const result = validateExemptions(before, after, ['zh-pinyin']);
        assert.equal(result.ok, false);
    }

    // Files snapshot for exempt topic cannot gain or lose content either.
    {
        const after = clone(before);
        after.files[key].value.items.push({ text: 'x' });
        const result = validateExemptions(before, after, ['zh-pinyin']);
        assert.equal(result.ok, false);
    }
});

test('validateExemptions detects byte-only change on structuredClone snapshots + Uint8Array bytes', () => {
    const before = cloneBaseline(); // structuredClone converts Buffer bytes to Uint8Array
    const after = clone(before);
    const pinyinTopic = findTopic(before.manifest, 'zh-pinyin');
    const key = fileKey(pinyinTopic.levels[0].file);
    assert.ok(before.files[key].bytes instanceof Uint8Array);

    // Byte-only change: raw string + recursive JSON value + sha256 + metadata remain unchanged.
    const originalRaw = after.files[key].raw;
    const originalValue = clone(after.files[key].value);
    const originalSha256 = after.files[key].sha256;
    const originalByte = after.files[key].bytes[0];
    after.files[key].bytes[0] = originalByte ^ 0xff;
    assert.equal(after.files[key].raw, originalRaw);
    assert.deepEqual(after.files[key].value, originalValue);
    assert.equal(after.files[key].sha256, originalSha256);

    const result = validateExemptions(before, after, ['zh-pinyin']);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'zh-pinyin' && v.field === 'fileRaw' && v.file === key));
});

test('validateExemptions detects added exempt-prefixed files derived from exempt ids', () => {
    const before = cloneBaseline();
    const after = clone(before);
    const addedKey = 'data/en/alphabet-extra.json';
    after.files[addedKey] = { raw: '{}', bytes: Buffer.from('{}'), value: {}, sha256: '' };

    const result = validateExemptions(before, after, ['en-alphabet']);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'en-alphabet' && v.field === 'fileAdded' && v.file === addedKey));
});

test('validateExemptions detects added zh-math-mul prefixed files in both hyphen/underscore forms', () => {
    const before = cloneBaseline();
    const after = clone(before);
    after.files['data/zh/math-mul-extra.json'] = { raw: '{}', value: {} };
    after.files['data/zh/math_mul-extra.json'] = { raw: '{}', value: {} };

    const result = validateExemptions(before, after, ['zh-math-mul']);
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.field === 'fileAdded' && v.file === 'data/zh/math-mul-extra.json'));
    assert.ok(result.violations.some(v => v.field === 'fileAdded' && v.file === 'data/zh/math_mul-extra.json'));
});

test('validateCounts checks per-level structure + accumulative monotonicity + optional B+ minima without shrinking', () => {
    const baseline = cloneBaseline();
    const manifest = baseline.manifest;

    // Structural integrity only (no numeric B+ target reduction; empty minima skips min checks).
    let result = validateCounts(manifest, {});
    assert.equal(result.ok, true, result.errors.join('\n'));

    // Accepted B+ table is checked, not lowered; use a synthetic manifest deliberately below every zh-idioms minimum.
    const synthetic = clone(manifest);
    const syntheticIdioms = findTopic(synthetic, 'zh-idioms');
    syntheticIdioms.levels.forEach(lv => {
        lv.count = 1; // deliberately below accepted per-level B+ minima; not based on live repo still being pre-B+
        if (lv.sliceTo != null) lv.sliceTo = 1;
    });
    result = validateCounts(synthetic, BPLUS_MINIMA);
    assert.equal(result.ok, false);
    const shortfall = result.violations.find(v => v.topicId === 'zh-idioms' && v.field === 'minRequired');
    assert.ok(shortfall, 'meaningful minRequired violation for synthetic below-minima cell');
    assert.equal(shortfall.level, 1);
    assert.ok(Number.isFinite(shortfall.minRequired) && shortfall.minRequired > 1);
    assert.ok(Number.isFinite(shortfall.currentlyFound) && shortfall.currentlyFound < shortfall.minRequired);
    assert.ok(shortfall.message.includes('minRequired'));
    assert.ok(shortfall.message.includes('currentlyFound'));
    assert.ok(!result.violations.some(v => v.field === 'padding' || v.field === 'synthetic')); // no filler shortcut

    // Per-level minRequired checks when minima supplied.
    const after = clone(manifest);
    const idioms = findTopic(after, 'zh-idioms');
    idioms.levels.forEach((lv, i) => {
        lv.count = 50; // not enough for higher accepted B+ cells
        if (lv.sliceTo != null) lv.sliceTo = 50;
    });
    // keep accumulative internal monotonicity + count=sliceTo + highest sliceTo=totalItems irrelevant here;
    // test only that minRequired violations name cells, not weaken minima.
    result = validateCounts(after, { 'zh-idioms': [50, 90, 120, 150, 180, 210, 240, 270, 290, 320] });
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'zh-idioms' && v.level === 2 && v.field === 'minRequired'));
    // Minima supplied are checked verbatim; not reduced to currently found counts.
    assert.ok(!result.violations.some(v => v.minRequired === 50 && v.level === 1)); // L1 already meets 50

    // Accumulative `count` + `sliceTo` monotonic + only increase; `sliceTo` highest=totalItems.
    const accumulative = clone(manifest);
    const words = findTopic(accumulative, 'zh-words');
    words.levels[3].sliceTo = words.levels[2].sliceTo - 1;
    words.levels[3].count = words.levels[3].sliceTo;
    result = validateCounts(accumulative, {});
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'zh-words' && v.field === 'sliceTo'));

    const accumulativeCount = clone(manifest);
    const phrases = findTopic(accumulativeCount, 'zh-phrases');
    phrases.levels[3].count = phrases.levels[3].count - 1;
    result = validateCounts(accumulativeCount, {});
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'zh-phrases' && v.field === 'count'));

    const accumulativeTotal = clone(manifest);
    const poems = findTopic(accumulativeTotal, 'zh-poems');
    poems.totalItems = poems.totalItems + 1;
    result = validateCounts(accumulativeTotal, {});
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'zh-poems' && v.field === 'totalItems'));

    // Independent per-level totals + counts.
    const independent = clone(manifest);
    const enWords = findTopic(independent, 'en-words');
    enWords.levels[0].count -= 1;
    result = validateCounts(independent, {});
    assert.equal(result.ok, false);
    assert.ok(result.violations.some(v => v.topicId === 'en-words' && v.field === 'totalItems'));

    // Invalid / negative / non-integer counts fail; no empty filler can pass structure.
    const invalid = clone(manifest);
    findTopic(invalid, 'en-common').levels[0].count = 0; // no empty per-level filler
    result = validateCounts(invalid, {});
    assert.equal(result.ok, false);
    findTopic(invalid, 'en-common').levels[0].count = -1;
    result = validateCounts(invalid, {});
    assert.equal(result.ok, false);
    findTopic(invalid, 'en-common').levels[0].count = 1.5;
    result = validateCounts(invalid, {});
    assert.equal(result.ok, false);
});

test('validateCounts skips exempt topic accumulative/independent total dispatch', () => {
    const manifest = cloneBaseline().manifest;
    const pinyin = findTopic(manifest, 'zh-pinyin');
    // Exempt topic counts need not sum to totalItems; exempt byte-identity/no-shrink are checked separately.
    pinyin.totalItems = Number(pinyin.totalItems || 0) + 12345;
    // Keep per-level counts valid + non-empty; only accumulative/independent total dispatch would fail this shape.
    const result = validateCounts(manifest, {});
    assert.equal(result.ok, true, result.errors.join('\n'));
    assert.ok(!result.violations.some(v => v.topicId === 'zh-pinyin' && v.field === 'totalItems'));
    assert.ok(!result.violations.some(v => v.topicId === 'zh-pinyin' && v.field === 'sliceTo'));
    assert.ok(!result.violations.some(v => v.topicId === 'zh-pinyin' && v.field === 'count' && String(v.message).includes('sum')));
});

test('no package.json change needed: custom test runner collects tests/regrade-levels.test.mjs', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs');
    // run-tests.mjs recursively collects *.test.mjs; no new dependency / script change.
    const runner = fs.readFileSync(path.join(ROOT, 'scripts', 'run-tests.mjs'), 'utf8');
    assert.ok(runner.includes('.test.mjs'));
});

// ---------------------------------------------------------------------------
// Task 2 — item identity + safe transformations + per-topic diff report.
// All fixtures are synthetic in-memory realistic samples; shipped data untouched.
// ---------------------------------------------------------------------------

const REALISTIC = {
    'zh-chars': {
        text: '禾',
        trad: '禾',
        pinyin: 'hé',
        meaning: 'grain',
        emoji: '🌾',
        words: [
            { text: '禾苗', pinyin: 'hé miáo' },
            { text: '禾穗', pinyin: 'hé suì' },
        ],
    },
    'zh-words': { text: '春风', pinyin: 'chūn fēng', meaning: 'spring breeze', emoji: '🌬️' },
    'zh-idioms': { text: '一心一意', pinyin: 'yì xīn yí yì', meaning: 'single-minded', emoji: '💖' },
    'zh-antonyms': {
        left: '大',
        right: '小',
        leftPinyin: 'dà',
        rightPinyin: 'xiǎo',
        emoji: '⚖️',
        mode: 'antonym',
        pairMode: 'directional',
    },
    'zh-synonyms': {
        left: '开心',
        right: '高兴',
        leftPinyin: 'kāi xīn',
        rightPinyin: 'gāo xìng',
        emoji: '😊',
    },
    'zh-phrases': { text: '太阳出来了', pinyin: 'tài yáng chū lái le', meaning: 'The sun has come out.', emoji: '☀️' },
    'zh-poems': {
        title: '咏鹅',
        author: '骆宾王',
        emoji: '🦢',
        lines: ['鹅鹅鹅', '曲项向天歌', '白毛浮绿水', '红掌拨清波'],
        pinyins: ['é é é', 'qū xiàng xiàng tiān gē', 'bái máo fú lǜ shuǐ', 'hóng zhǎng bō qīng bō'],
        text: '鹅鹅鹅。曲项向天歌。白毛浮绿水。红掌拨清波。',
        trad: '鵝鵝鵝。曲項向天歌。白毛浮綠水。紅掌撥清波。',
    },
    'zh-word-pairs': {
        text: '西红柿',
        pinyin: 'xī hóng shì',
        parts: [
            { text: '西', pinyin: 'xī' },
            { text: '红', pinyin: 'hóng' },
            { text: '柿', pinyin: 'shì' },
        ],
        partPinyins: ['xī', 'hóng', 'shì'],
        left: '西',
        right: '柿',
        leftPinyin: 'xī',
        rightPinyin: 'shì',
        mid: '红',
        midPinyin: 'hóng',
        blockedLeft: ['公'],
        blockedRight: ['瓜'],
        blockedParts: ['绿'],
        emoji: '🍅',
        meaning: 'tomato',
    },
    'en-word-pairs': {
        text: 'hot dog',
        left: 'hot',
        right: 'dog',
        blockedLeft: ['bath'],
        blockedRight: ['dial'],
        difficulty: 1,
        zh: '热狗',
        emoji: '🌭',
    },
    'en-dialogues': {
        id: 'd01-01',
        scene: '初次见面',
        text: '初次见面',
        emoji: '🤝',
        level: 1,
        turns: [
            { speaker: 'A', text: 'Hello!', zh: '你好！' },
            { speaker: 'B', text: 'Hi!', zh: '嗨！' },
        ],
    },
    'en-sentences': { text: 'Good morning', zh: '早上好', emoji: '🌅' },
    'en-common': { text: 'zero', zh: '零', emoji: '0️⃣' },
    'en-words': { text: 'cat', zh: '猫', emoji: '🐱' },
};

test('item identity: itemKey normalized per type + realistic shipped shapes + aliases', () => {
    // zh-chars
    assert.equal(itemKey('zh-chars', REALISTIC['zh-chars']), itemKey('chars', { ...REALISTIC['zh-chars'], text: ' 禾 ' }));
    assert.equal(itemKey('zh-chars', REALISTIC['zh-chars']), '禾');
    assert.equal(itemKey('zh-words', REALISTIC['zh-words']), '春风');
    assert.equal(itemKey('zh-idioms', REALISTIC['zh-idioms']), '一心一意');
    assert.equal(itemKey('idioms', REALISTIC['zh-idioms']), itemKey('zh-idioms', REALISTIC['zh-idioms']));
    assert.equal(itemKey('zh-phrases', REALISTIC['zh-phrases']), '太阳出来了');
    assert.equal(itemKey('phrases', REALISTIC['zh-phrases']), itemKey('zh-phrases', REALISTIC['zh-phrases']));
    assert.equal(itemKey('zh-word-pairs', REALISTIC['zh-word-pairs']), '西红柿');
    assert.equal(itemKey('word-pairs', REALISTIC['zh-word-pairs']), itemKey('zh-word-pairs', REALISTIC['zh-word-pairs']));
    assert.equal(itemKey('en-word-pairs', REALISTIC['en-word-pairs']), 'hot dog');
    assert.equal(itemKey('en-word-pairs', { ...REALISTIC['en-word-pairs'], text: ' Hot   Dog ' }), 'hot dog');
    assert.equal(itemKey('en-sentences', REALISTIC['en-sentences']), 'good morning');
    assert.equal(itemKey('en-sentences', { ...REALISTIC['en-sentences'], text: ' Good   Morning ' }), 'good morning');
    assert.equal(itemKey('en-common', REALISTIC['en-common']), 'zero');
    assert.equal(itemKey('en-words', { text: ' Hot   Dog ' }), 'hot dog');
    assert.equal(itemKey('en-words', { text: 'CAT' }), itemKey('en-words', { text: 'cat' }));
    assert.equal(itemKey('zh-words', { text: '春风 ' }), itemKey('zh-words', { text: ' 春风' }));

    // type aliases, zh-* + unprefixed
    for (const [alias, id] of Object.entries({
        chars: 'zh-chars',
        idioms: 'zh-idioms',
        antonyms: 'zh-antonyms',
        synonyms: 'zh-synonyms',
        poems: 'zh-poems',
        phrases: 'zh-phrases',
        dialogues: 'en-dialogues',
        sentences: 'en-sentences',
        common: 'en-common',
    })) {
        const sample = clone(REALISTIC[id] || { text: '样例', left: '大', right: '小', title: '咏鹅', author: '骆宾王' });
        assert.equal(itemKey(alias, sample), itemKey(id, sample), `${alias} alias`);
    }

    // itemText + levelName
    assert.equal(itemText(REALISTIC['zh-chars']), '禾');
    assert.equal(itemText(REALISTIC['zh-poems']), REALISTIC['zh-poems'].text);
    assert.equal(itemText(REALISTIC['en-dialogues']), '初次见面');
    assert.equal(itemText('plain'), 'plain');
    assert.equal(levelName({ level: 10, anchor: '探索', name: '高中', grade: '初三' }), '探索');
    assert.equal(levelName({ name: '一年级' }), '一年级');
    assert.equal(levelName(3), '3');
    assert.equal(HIGHEST_NAME, '探索');
});

test('item identity: reverseKey symmetry strict', () => {
    const syn = REALISTIC['zh-synonyms'];
    assert.equal(reverseKey(' 开心 | 高兴 '), '高兴|开心'); // string keys normalized too
    const rev = { ...syn, left: syn.right, right: syn.left, leftPinyin: syn.rightPinyin, rightPinyin: syn.leftPinyin };
    assert.equal(reverseKey(rev), itemKey('zh-synonyms', syn));
    assert.equal(reverseKey(reverseKey(syn)), itemKey('zh-synonyms', syn));
    const ant = REALISTIC['zh-antonyms'];
    const revAnt = { ...ant, left: ant.right, right: ant.left, leftPinyin: ant.rightPinyin, rightPinyin: ant.leftPinyin };
    assert.equal(reverseKey(revAnt), itemKey('zh-antonyms', ant));
    assert.equal(reverseKey(reverseKey(ant)), itemKey('zh-antonyms', ant));
});

test('item identity: poemKey + dialogueKey normalization + identity fields preserved', () => {
    const poem = REALISTIC['zh-poems'];
    assert.equal(poemKey(poem), poemKey({ ...poem, title: ' 咏鹅 ', author: ' 骆宾王 ', lines: ['other'], text: 'changed', trad: 'changed' }));
    assert.equal(poemKey(poem), poemKey({ ...poem, title: '咏鹅', author: '骆宾王' }));
    assert.notEqual(poemKey(poem), poemKey({ ...poem, title: '静夜思' }));
    assert.notEqual(poemKey(poem), poemKey({ ...poem, author: '李白' }));
    assert.equal(itemKey('zh-poems', poem), poemKey(poem));
    assert.equal(itemKey('poems', poem), poemKey(poem));

    const dlg = REALISTIC['en-dialogues'];
    assert.equal(dialogueKey(dlg), dialogueKey({ ...dlg, id: ' D01-01 ', scene: 'other', turns: [] }));
    assert.equal(dialogueKey({ ...dlg, id: '' }), dialogueKey({ ...dlg, id: '' }));
    assert.notEqual(dialogueKey({ ...dlg, id: 'd01-02' }), dialogueKey(dlg));
    assert.equal(itemKey('en-dialogues', dlg), dialogueKey(dlg));
    assert.equal(itemKey('dialogues', dlg), dialogueKey(dlg));
});

test('item identity: moveItem returns same object reference + value + all fields unchanged', () => {
    const original = clone(REALISTIC['zh-word-pairs']);
    original.extraFutureField = { nested: [1, 2, 3] };
    const snapshot = clone(original);
    const moved = moveItem(original);
    assert.equal(moved, original); // object reference preserved
    assert.deepEqual(moved, snapshot); // value + all fields preserved
    assert.deepEqual(original, snapshot); // caller input not mutated
    assert.equal(moveItem(original).mid, original.mid);
    assert.equal(moveItem(original).blockedParts, original.blockedParts);
});

test('item identity: applyMoveUp + applyMoveDown preserve count + all fields + no mutation + matching', () => {
    const a = { ...clone(REALISTIC['zh-idioms']), text: '甲乙丙丁', custom: { x: 1 } };
    const b = { ...clone(REALISTIC['zh-idioms']), text: '子丑寅卯', custom: { x: 2 } };
    const c = { ...clone(REALISTIC['zh-idioms']), text: '春夏秋冬', custom: { x: 3 } };
    const d = { ...clone(REALISTIC['zh-idioms']), text: '金木水火', custom: { x: 4 } };
    const original = [a, b, c, d];
    const originalSnapshot = clone(original);

    // matching by stable key
    const keyB = itemKey('zh-idioms', b);
    let out = applyMoveUp(original, keyB);
    assert.deepEqual(out, [b, a, c, d]);
    assert.equal(out.length, original.length);
    assert.equal(out[0], b); // object reference + value + fields preserved
    assert.notEqual(out, original); // output container is a copy
    assert.deepEqual(original, originalSnapshot); // caller input not mutated

    // matching by numeric index + steps
    out = applyMoveUp(original, 2, 2);
    assert.deepEqual(out, [c, a, b, d]);
    assert.equal(out.length, original.length);
    out = applyMoveDown(original, 0, 2);
    assert.deepEqual(out, [b, c, a, d]);
    assert.equal(out.length, original.length);
    out = applyMoveDown(original, keyB);
    assert.deepEqual(out, [a, c, b, d]);
    assert.equal(out.length, original.length);
    // matching by predicate
    out = applyMoveUp(original, it => it.text === '春夏秋冬');
    assert.deepEqual(out, [a, c, b, d]);
    // clamp at boundaries
    assert.deepEqual(applyMoveUp(original, 0, 5), original); // can't move above top; value equality
    assert.notEqual(applyMoveUp(original, 0, 5), original); // but output is a copy
    assert.deepEqual(applyMoveDown(original, 3, 5), original);
    assert.deepEqual(applyMoveUp(original, keyB, 99), [b, a, c, d]); // clamped to top
    assert.deepEqual(applyMoveDown(original, keyB, 99), [a, c, d, b]); // clamped to bottom
    // no match returns copy unchanged
    const noMatch = applyMoveUp(original, 'no-such-key');
    assert.deepEqual(noMatch, original);
    assert.notEqual(noMatch, original);
    assert.equal(noMatch.status, 'unverified_keep'); // reported, not silently changed
    assert.deepEqual(original, originalSnapshot);
    // invalid steps return copy unchanged + explicit not-moved status, never `move-up` / `move-down` / ok:true
    for (const move of [applyMoveUp, applyMoveDown]) {
        for (const invalidSteps of [0, -1, -3, 1.5, NaN, Infinity, '1', 'true', null, {}, [], false]) {
            const invalid = move(original, keyB, invalidSteps);
            assert.deepEqual(invalid, original, `${move.name} invalid=${JSON.stringify(invalidSteps)}`);
            assert.notEqual(invalid, original);
            assert.equal(invalid.ok, false, `${move.name} invalid=${String(invalidSteps)} ok`);
            assert.equal(invalid.status, 'unverified_keep', `${move.name} invalid=${String(invalidSteps)} status`);
            assert.equal(invalid.status === 'move-up' || invalid.status === 'move-down', false);
            assert.ok(String(invalid.reason).includes('invalid steps'));
        }
    }
    // valid boundary no-ops are explicitly `no-op`, not invalid-step `move-*`
    const topNoOp = applyMoveUp(original, 0, 5);
    assert.deepEqual(topNoOp, original);
    assert.equal(topNoOp.ok, true);
    assert.equal(topNoOp.status, 'no-op');
    const bottomNoOp = applyMoveDown(original, original.length - 1, 5);
    assert.deepEqual(bottomNoOp, original);
    assert.equal(bottomNoOp.ok, true);
    assert.equal(bottomNoOp.status, 'no-op');
    // full field preservation
    const [x, y] = applyMoveUp([REALISTIC['zh-word-pairs'], { ...REALISTIC['zh-word-pairs'], text: '其他' }], itemKey('zh-word-pairs', REALISTIC['zh-word-pairs']));
    void x; void y;
    const pairs = [clone(REALISTIC['zh-word-pairs']), { ...clone(REALISTIC['zh-word-pairs']), text: '其他' }];
    const movedPairs = applyMoveUp(pairs, itemKey('zh-word-pairs', pairs[0]));
    assert.deepEqual(movedPairs[0], pairs[0]);
    assert.deepEqual(movedPairs[1], pairs[1]);
});

test('item identity: replaceItem requires checked replacement; checked preserves + maps old→new + all fields', () => {
    const original = clone(REALISTIC['zh-chars']);
    const originalSnapshot = clone(original);
    const replacement = {
        ...clone(original),
        pinyin: 'hé', // verified correction would change something; arbitrary synthetic change ok
        meaning: 'grain plant',
        extraNewField: { nested: true },
        emoji: original.emoji,
    };
    const replacementSnapshot = clone(replacement);

    // blocked variants: replacementChecked must be strictly `true`; object checks / truthy values are insufficient
    for (const checks of [
        undefined, null, false, 0, 1, 'true', 'yes', {}, [],
        { verified: false }, { verified: true }, { verified: 1 }, { verified: 'true' }, {},
        { verified: true, accuracyVerified: 'true' }, { verified: true, accuracyVerified: 1 },
        { verified: true, accuracyVerified: true, sourceVerified: true },
        { verified: true, accuracyVerified: true, sourceVerified: true, extraChecked: true },
        { verified: true, other: false }, { replacementChecked: true },
    ]) {
        const r = replaceItem(original, replacement, checks, 'zh-chars');
        assert.equal(r.ok, false, `checks=${JSON.stringify(checks)}`);
        assert.equal(r.status, 'unverified_keep');
        assert.equal(r.to, original); // original left in place
        assert.equal(r.to === replacement, false);
        assert.equal(r.from, original);
        assert.equal(r.map, null);
        assert.equal(r.originalToProposed, null); // alias safe
        assert.deepEqual(original, originalSnapshot); // no silent change
        assert.deepEqual(replacement, replacementSnapshot);
        assert.equal(r.to === r.from, true);
    }

    // checked variants: strictly `replacementChecked === true`; object checks are blocked
    const checkedForms = [true];
    for (const checks of checkedForms) {
        const r = replaceItem(original, replacement, checks, 'zh-chars');
        assert.equal(r.ok, true, `checks=${JSON.stringify(checks)}`);
        assert.equal(r.status, 'replace');
        assert.equal(r.to, replacement); // `to === new`
        assert.equal(r.to === original, false);
        assert.equal(r.proposed, replacement);
        assert.equal(r.from, original);
        assert.equal(r.original, original);
        // original→proposed map keyed by stable key
        const fromKey = itemKey('zh-chars', original);
        const toKey = itemKey('zh-chars', replacement);
        assert.deepEqual(r.map, { [fromKey]: toKey });
        assert.deepEqual(r.originalToProposed, { [fromKey]: toKey });
        // new fields preserved only when checked
        assert.deepEqual(r.to.extraNewField, { nested: true });
        assert.equal(r.to.trad, original.trad);
        assert.equal(r.to.pinyin, replacement.pinyin);
        assert.equal(r.to.meaning, replacement.meaning);
        assert.equal(r.to.emoji, replacement.emoji);
        assert.deepEqual(r.to.words, original.words);
    }

    // what a blocked replacement would have proposed remains visible but `to` stays original.
    const blocked = replaceItem(original, replacement, false, 'zh-chars');
    assert.equal(blocked.proposedReplacement, replacement); // extra explicit alias
    assert.equal(blocked.to, original);
});

test('item identity: applyReplace returns new array; checked replaces matching + keeps others; blocked keeps original + unverified_keep', () => {
    const a = { ...clone(REALISTIC['en-words']), text: 'cat' };
    const b = { ...clone(REALISTIC['en-words']), text: 'dog' };
    const c = { ...clone(REALISTIC['en-words']), text: 'sun' };
    const replacement = { ...clone(b), zh: '犬', extraVerifiedField: 'kept' };
    const original = [a, b, c];
    const originalSnapshot = clone(original);
    const match = itemKey('en-words', b);

    // blocked
    let out = applyReplace(original, match, replacement, false, 'en-words');
    assert.deepEqual(out, original); // original in place
    assert.notEqual(out, original); // output container copied
    assert.equal(out.status, 'unverified_keep');
    assert.equal(out.ok, false);
    assert.deepEqual(out.report.status, 'unverified_keep');
    assert.deepEqual(original, originalSnapshot); // no mutation
    assert.deepEqual(out[1], b); // no silently changed replacement

    // any object `replacementChecked`, even all-true, remains blocked; strictly `=== true`
    for (const checks of [{}, { verified: true }, { verified: true, accuracyVerified: true }, { replacementChecked: true }, { verified: 1 }, { verified: 'true' }, 1, 'true', null]) {
        const blocked = applyReplace(original, match, replacement, checks, 'en-words');
        assert.deepEqual(blocked, original);
        assert.equal(blocked.status, 'unverified_keep');
        assert.equal(blocked.ok, false);
    }

    // checked by key
    out = applyReplace(original, match, replacement, true, 'en-words');
    assert.deepEqual(out, [a, replacement, c]);
    assert.equal(out[0], a); // untouched references + fields
    assert.equal(out[1], replacement);
    assert.equal(out[1].extraVerifiedField, 'kept');
    assert.equal(out[2], c);
    assert.equal(out.length, original.length); // replace doesn't change count
    assert.equal(out.status, 'replace');
    assert.deepEqual(original, originalSnapshot);

    // checked by numeric index + predicate
    assert.deepEqual(applyReplace(original, 1, replacement, true, 'en-words'), [a, replacement, c]);
    assert.deepEqual(applyReplace(original, it => it.text === 'dog', replacement, true, 'en-words'), [a, replacement, c]);
    // no match returns original copy + unverified_keep
    out = applyReplace(original, 'nope', replacement, true, 'en-words');
    assert.deepEqual(out, original);
    assert.notEqual(out, original);
    assert.equal(out.status, 'unverified_keep');
});

test('item identity: addVerified requires exactly six true checks; checked cloned; blocked source_shortfall; extra checks not gating', () => {
    const REQUIRED = ['sourceVerified', 'licenseVerified', 'accuracyVerified', 'noDuplicate', 'noShrink', 'gradeVerified'];
    const fullChecks = Object.fromEntries(REQUIRED.map(k => [k, true]));
    const EXTRA_CHECKS = ['source', 'sourceVersion', 'sourceUrl', 'license', 'provenance', 'attribution', 'changes', 'conditions', 'accuracyChecked', 'renderingChecked', 'simplicityChecked', 'reusePermission', 'xinhuaVerified'];
    const item = clone(REALISTIC['en-dialogues']);
    item.extraFutureField = { preserved: [1, 2] };
    const itemSnapshot = clone(item);

    // all six checks required === true
    for (const k of REQUIRED) {
        for (const bad of [false, 1, 'true', {}, null, undefined, 'yes']) {
            const checks = { ...fullChecks, [k]: bad };
            const r = addVerified(item, checks);
            assert.equal(r.ok, false, `${k}=${JSON.stringify(bad)}`);
            assert.equal(r.status, 'source_shortfall'); // not `unverified_keep` for new additions
            assert.equal(r.item, null);
            assert.equal(r.proposed, item);
            assert.ok(Array.isArray(r.reasons) && r.reasons.length > 0);
            assert.ok(r.reasons.some(reason => String(reason).includes(k)), `reason names ${k}`);
            assert.deepEqual(item, itemSnapshot);
        }
        const r = addVerified(item, { ...fullChecks, [k]: true });
        assert.equal(r.ok, true);
    }

    // `checks` can include extra source/license/provenance fields; only six gate.
    const richChecks = { ...fullChecks, ...Object.fromEntries(EXTRA_CHECKS.map(k => [k, k === 'xinhuaVerified' ? true : 'metadata only'])) };
    const checked = addVerified(item, richChecks);
    assert.equal(checked.ok, true, checked.reasons.join('\n'));
    assert.equal(checked.status, 'added');
    assert.notEqual(checked.item, item); // cloned
    assert.deepEqual(checked.item, itemSnapshot); // all fields preserved
    assert.deepEqual(item, itemSnapshot); // caller input not mutated
    checked.item.turns[0].text = 'MUTATED OUTPUT';
    checked.item.extraFutureField.preserved.push(3);
    assert.deepEqual(item, itemSnapshot); // checked output is a clone, caller input safe

    // blocked truthy checks insufficient
    for (const checks of [undefined, null, {}, { verified: true }, fullChecks && { ...fullChecks, noShrink: 'true' }, { ...fullChecks, noShrink: 1 }, { ...fullChecks, noShrink: {} }]) {
        const r = addVerified(item, checks);
        assert.equal(r.ok, false);
        assert.equal(r.status, 'source_shortfall');
        assert.equal(r.item, null);
    }
});

test('item identity: applyAdd returns new array; blocked keeps original + source_shortfall; checked appends cloned; optional noDuplicateKeys honored', () => {
    const REQUIRED = ['sourceVerified', 'licenseVerified', 'accuracyVerified', 'noDuplicate', 'noShrink', 'gradeVerified'];
    const fullChecks = { ...Object.fromEntries(REQUIRED.map(k => [k, true])), topicId: 'zh-phrases' };
    const existing = [clone(REALISTIC['zh-phrases']), { ...clone(REALISTIC['zh-phrases']), text: '花儿开了' }];
    const existingSnapshot = clone(existing);
    const addition = { ...clone(REALISTIC['zh-phrases']), text: '鸟儿唱歌', pinyin: 'niǎo er chàng gē', meaning: 'birds singing', emoji: '🐦', extraField: 'preserved' };
    const additionSnapshot = clone(addition);

    // blocked
    let out = applyAdd(existing, addition, { ...fullChecks, sourceVerified: false });
    assert.equal(out.ok, false);
    assert.equal(out.status, 'source_shortfall');
    assert.deepEqual(out.items, existing); // original items in place
    assert.notEqual(out.items, existing); // output container copy
    assert.deepEqual(existing, existingSnapshot);
    assert.equal(out.items.length, existing.length);
    assert.ok(out.reasons.some(r => String(r).includes('sourceVerified')));

    // checked appends cloned item; no matching invented; output copy
    out = applyAdd(existing, addition, fullChecks);
    assert.equal(out.ok, true, out.reasons.join('\n'));
    assert.equal(out.status, 'added');
    assert.equal(out.items.length, existing.length + 1);
    assert.deepEqual(out.items.slice(0, existing.length), existing);
    assert.notEqual(out.items, existing);
    const appended = out.items[out.items.length - 1];
    assert.notEqual(appended, addition); // cloned
    assert.deepEqual(appended, additionSnapshot);
    appended.extraField = 'changed';
    assert.equal(addition.extraField, 'preserved');
    assert.deepEqual(existing, existingSnapshot);

    // optional noDuplicateKeys list check; can't invent dedup, only verify caller-provided keys + current keys
    const topicId = 'zh-phrases';
    const knownKeys = existing.map(it => itemKey(topicId, it));
    const dupAddition = { ...clone(existing[0]) };
    let dup = applyAdd(existing, dupAddition, fullChecks, knownKeys, topicId);
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 'source_shortfall');
    assert.deepEqual(dup.items, existing);
    // also checks currently present keys even when knownKeys only lists extra keys
    dup = applyAdd(existing, dupAddition, fullChecks, ['some-other-key'], topicId);
    assert.equal(dup.ok, false);
    assert.ok(dup.reasons.some(r => String(r).includes('duplicate')));
});

test('item identity: removeNet reason enum + required proofs; checked remove-net; blocked unverified_keep', () => {
    const item = clone(REALISTIC['en-word-pairs']);
    const itemSnapshot = clone(item);
    const baseChecks = { proven: true, replacementOrSourceChecked: true, noShrink: true };

    for (const reason of ['invalid', 'duplicate', 'clearly_unsuitable']) {
        const r = removeNet(item, { ...baseChecks, reason });
        assert.equal(r.ok, true, r.reasons && r.reasons.join('\n'));
        assert.equal(r.status, 'remove-net');
        assert.equal(r.removed, item); // original preserved in output reference
        assert.equal(r.item, item); // alias
        assert.equal(r.reason, reason);
        assert.deepEqual(item, itemSnapshot); // no mutation
    }

    // reason enum enforcement
    for (const reason of [undefined, null, '', 'INVALID', 'invalid ', 'remove', 'remove-net', 'source_shortfall', 'unverified', 'shrink', 'clearly unsuitable', 'other', 1, true]) {
        const r = removeNet(item, { ...baseChecks, reason });
        assert.equal(r.ok, false, `reason=${String(reason)}`);
        assert.equal(r.status, 'unverified_keep');
        assert.equal(r.item, item); // keeps original
        assert.equal(r.removed, null); // nothing silently removed
        assert.deepEqual(item, itemSnapshot);
    }

    // each proof required === true
    for (const k of ['proven', 'replacementOrSourceChecked', 'noShrink']) {
        for (const bad of [false, 1, 'true', {}, undefined]) {
            const r = removeNet(item, { reason: 'invalid', ...baseChecks, [k]: bad });
            assert.equal(r.ok, false, `${k}=${JSON.stringify(bad)}`);
            assert.equal(r.status, 'unverified_keep');
            assert.equal(r.item, item);
        }
    }

    // no checks at all
    const r = removeNet(item, { reason: 'invalid' });
    assert.equal(r.ok, false);
    assert.equal(r.status, 'unverified_keep');
});

test('item identity: applyRemoveNet removes matching only when checks + noShrink proofs; blocked returns original + unverified_keep', () => {
    const a = { ...clone(REALISTIC['en-sentences']), text: 'Hello' };
    const b = { ...clone(REALISTIC['en-sentences']), text: 'Good morning' };
    const c = { ...clone(REALISTIC['en-sentences']), text: 'Thank you' };
    const original = [a, b, c];
    const originalSnapshot = clone(original);
    const checks = { reason: 'duplicate', proven: true, replacementOrSourceChecked: true, noShrink: true };
    const keyB = itemKey('en-sentences', b);

    // blocked checks
    for (const badChecks of [
        {},
        { ...checks, proven: false },
        { ...checks, replacementOrSourceChecked: false },
        { ...checks, noShrink: false },
        { ...checks, reason: 'unverified_keep' },
        { ...checks, proven: 1 },
    ]) {
        const out = applyRemoveNet(original, keyB, badChecks);
        assert.equal(out.ok, false);
        assert.equal(out.status, 'unverified_keep');
        assert.deepEqual(out.items, originalSnapshot); // original array copy + order + values
        assert.notEqual(out.items, original); // output container copied
        assert.equal(out.removed, null);
        assert.deepEqual(original, originalSnapshot); // caller input untouched
    }

    // blocked match
    let out = applyRemoveNet(original, 'no-such', checks);
    assert.equal(out.ok, false);
    assert.equal(out.status, 'unverified_keep');
    assert.deepEqual(out.items, originalSnapshot);

    // checked by key
    out = applyRemoveNet(original, keyB, checks);
    assert.equal(out.ok, true, out.reasons ? out.reasons.join('\n') : '');
    assert.equal(out.status, 'remove-net');
    assert.deepEqual(out.items, [a, c]); // only matching item removed
    assert.equal(out.removed, b);
    assert.equal(out.items.length, original.length - 1); // direct helper shrinks; caller must separately prove no-shrink
    assert.deepEqual(original, originalSnapshot);

    // checked by numeric index + predicate
    assert.deepEqual(applyRemoveNet(original, 0, checks).items, [b, c]);
    assert.deepEqual(applyRemoveNet(original, it => it.text === 'Good morning', checks).items, [a, c]);
});

test('item identity: applyRemoveNet optional compensationProof + separately validateNoShrink on legal + shrink scenarios', () => {
    // Canonical 3-arg form relies on checks.noShrink + checks.replacementOrSourceChecked;
    // optional 4th `compensationProof` (when supplied) must prove final no-shrink + replacement/source.
    const a = { text: 'a', keep: true };
    const b = { text: 'b', keep: true };
    const checks = { reason: 'duplicate', proven: true, replacementOrSourceChecked: true, noShrink: true, topicId: '' };

    const items = [a, b];
    const keyA = itemKey('', a); // unknown type key uses normalized text

    const out = applyRemoveNet(items, keyA, checks); // pure canonical 3-arg
    assert.equal(out.ok, true);

    // optional `compensationProof`, when supplied, gates removing.
    const outBlocked = applyRemoveNet(items, keyA, checks, false);
    assert.equal(outBlocked.ok, false);
    assert.equal(outBlocked.status, 'unverified_keep');
    assert.deepEqual(outBlocked.items, items);
    assert.equal(outBlocked.removed, null);

    const outCompensation = applyRemoveNet(items, keyA, checks, { noShrink: true, replacementOrSourceChecked: true });
    assert.equal(outCompensation.ok, true);

    // No-shrink is separately checked on final compensated output, not inferred by applyRemoveNet.
    const removed = applyRemoveNet(items, keyA, checks); // `remove-net`
    assert.equal(removed.ok, true);
    assert.equal(removed.status, 'remove-net');
    const replacement = { ...a, text: 'a replacement verified' }; // synthetic test-only compensation; not invented shipped content

    // legal `remove-net` compensated scenario: one removed + one verified replacement/source added; totals/counts not shrink.
    // Original [a,b]; removing a leaves [b]; adding verified replacement for a restores count; replacementOrSourceChecked=true.
    const legalFinalItems = [...removed.items, replacement]; // final [b, replacement]
    assert.equal(legalFinalItems.length, items.length);
    const beforeSnapshot = {
        counts: { t: [items.length] },
        totals: { t: items.length },
        slices: { t: [null] },
    };
    const legalAfter = {
        counts: { t: [legalFinalItems.length] },
        totals: { t: legalFinalItems.length },
        slices: { t: [null] },
    };
    assert.equal(validateNoShrink(beforeSnapshot, legalAfter).ok, true);

    // rejected shrink scenario: removal without verified replacement/source would shrink; not reclassified as remove+add.
    const shrinkAfter = {
        counts: { t: [removed.items.length] },
        totals: { t: removed.items.length },
        slices: { t: [null] },
    };
    assert.equal(shrinkAfter.counts.t[0], items.length - 1);
    const shrinkResult = validateNoShrink(beforeSnapshot, shrinkAfter);
    assert.equal(shrinkResult.ok, false);
    assert.ok(shrinkResult.violations.some(v => v.topicId === 't' && v.field === 'count'));
    assert.ok(shrinkResult.violations.some(v => v.topicId === 't' && v.field === 'totalItems'));
});

test('item identity: makeDiffReport contains every required field; conservative per-key diff + original→proposed + aliases', () => {
    const a = { ...clone(REALISTIC['zh-idioms']), text: '一心一意' };
    const b = { ...clone(REALISTIC['zh-idioms']), text: '三心二意' };
    const c = { ...clone(REALISTIC['zh-idioms']), text: '七上八下' };
    const original = [a, b];
    const originalSnapshot = clone(original);

    const REQUIRED_FIELDS = [
        'topic', 'topicId', 'level', 'oldCount', 'newCount', 'count',
        'oldItems', 'newItems', 'original', 'proposed', 'originalItems', 'proposedItems',
        'originalToProposed', 'original→proposed',
        'keep', 'kept', 'added', 'remove-net', 'removedNet', 'removed', 'replace', 'replaced',
        'move-up', 'movedUp', 'move-down', 'movedDown',
        'source_shortfall', 'sourceShortfall', 'unverified_keep', 'unverifiedKeep',
        'factual', 'factualFindings', 'source-license', 'sourceLicenseFindings',
        'oldSliceTo', 'newSliceTo', 'minRequired', 'meetsMin', 'sourceShortfallReason',
        'status', 'partial_progress', 'all_cells_meet_B+', 'allCellsMeetBPlus',
        // plan-global aliases
        'currentBaseline', 'finalCount', 'totalBefore', 'totalAfter', 'addedItems',
        'l1Findings', 'progressionFindings', 'highestFindings',
    ];

    // unchanged
    let report = makeDiffReport('zh-idioms', original, clone(original), { level: 1, minRequired: 0 });
    for (const field of REQUIRED_FIELDS) assert.ok(Object.prototype.hasOwnProperty.call(report, field), `field ${field}`);
    assert.equal(report.topic, 'zh-idioms');
    assert.equal(report.topicId, 'zh-idioms');
    assert.equal(report.level, 1);
    assert.equal(report.oldCount, 2);
    assert.equal(report.newCount, 2);
    assert.equal(report.count, 2);
    assert.deepEqual(report.oldItems, original);
    assert.deepEqual(report.newItems, original);
    assert.deepEqual(report.originalItems, original);
    assert.deepEqual(report.proposedItems, original);
    assert.deepEqual(report.original, original);
    assert.deepEqual(report.proposed, original);
    assert.notEqual(report.oldItems, original); // output containers are copies
    assert.notEqual(report.originalItems, original);

    const keyA = itemKey('zh-idioms', a);
    const keyB = itemKey('zh-idioms', b);
    assert.equal(report.originalToProposed[keyA], keyA);
    assert.equal(report.originalToProposed[keyB], keyB);
    assert.deepEqual(report.originalToProposed, { [keyA]: keyA, [keyB]: keyB });
    assert.deepEqual(report['original→proposed'], report.originalToProposed);
    assert.ok(report.kept.includes(keyA));
    assert.ok(report.kept.includes(keyB));
    assert.ok(report.keep.includes(keyA));
    assert.deepEqual(report.added, []);
    assert.deepEqual(report.removedNet, []);
    assert.deepEqual(report.removed, []);
    assert.deepEqual(report['remove-net'], []);
    assert.deepEqual(report.replaced, []);
    assert.deepEqual(report.replace, []);
    assert.deepEqual(report.movedUp, []);
    assert.deepEqual(report.movedDown, []);
    assert.deepEqual(report['move-up'], []);
    assert.deepEqual(report['move-down'], []);
    assert.deepEqual(report.sourceShortfall, []);
    assert.deepEqual(report.source_shortfall, []);
    assert.deepEqual(report.unverifiedKeep, []);
    assert.deepEqual(report.unverified_keep, []);
    assert.deepEqual(report.factualFindings, []);
    assert.deepEqual(report.factual, []);
    assert.deepEqual(report.sourceLicenseFindings, []);
    assert.deepEqual(report['source-license'], []);
    assert.equal(report.oldSliceTo, null);
    assert.equal(report.newSliceTo, null);
    assert.equal(report.minRequired, 0);
    assert.equal(report.meetsMin, true);
    assert.equal(report.sourceShortfallReason, '');
    assert.equal(report.partial_progress, false);
    assert.equal(report['all_cells_meet_B+'], false); // conservative unless full scope checked
    assert.equal(report.allCellsMeetBPlus, false);
    assert.equal(report.status, 'partial_progress'); // one level can't prove all cells
    assert.deepEqual(original, originalSnapshot); // no mutation

    // matching key + changed value → replace; no invented fields; factual review conservative
    const bChanged = { ...b, meaning: 'carefully rechecked meaning', extraVerifiedField: 'x' };
    report = makeDiffReport('zh-idioms', original, [a, bChanged], { level: 1, minRequired: 0 });
    assert.ok(report.kept.includes(keyA));
    assert.equal(report.kept.includes(keyB), false);
    assert.ok(report.replacedKeys.includes(keyB) || report.replaced.some(r => (r.from || r.key || r.originalKey) === keyB));
    assert.equal(report.originalToProposed[keyB], keyB);
    assert.ok(report.factualFindings.length > 0); // changed value needs factual verification; don't claim B+
    assert.equal(report['all_cells_meet_B+'], false);

    // checked replacements can map old key→proposed key; added + removed + replacements + moved
    const renamedReplacement = { ...b, text: '三思而行', pinyin: 'sān sī ér xíng' }; // new key replacement
    const replacements = [{ from: keyB, to: itemKey('zh-idioms', renamedReplacement), reason: 'verified replacement' }];
    const addedItem = { ...clone(a), text: '举一反三' };
    const removedItem = { ...clone(a), text: '已经移除' };
    // proposed includes a (kept), renamed replacement for b, addedItem; original has a,b,removedItem
    const originalForMap = [a, b, removedItem];
    const proposedForMap = [a, renamedReplacement, addedItem];
    report = makeDiffReport('zh-idioms', originalForMap, proposedForMap, {
        level: 1,
        minRequired: 0,
        replacements,
        movedUp: [keyA],
        movedDown: [{ key: keyB, from: 3, to: 1, reason: 'supplied move-down' }],
        sourceShortfall: [{ cell: 'L1', reason: 'no verified source' }],
        sourceShortfallReason: 'no verified source',
        unverifiedKeep: [{ key: keyB, reason: 'unverified existing retained' }],
        factualFindings: ['pinyin needs independent check'],
        sourceLicenseFindings: ['license not verified'],
    });
    const keyRemoved = itemKey('zh-idioms', removedItem);
    const keyRenamed = itemKey('zh-idioms', renamedReplacement);
    const keyAdded = itemKey('zh-idioms', addedItem);
    assert.equal(report.originalToProposed[keyA], keyA); // matching keep/moved
    assert.equal(report.originalToProposed[keyA] /* movedUp doesn't create separate mapping */, keyA);
    assert.equal(report.originalToProposed[keyB], keyRenamed); // checked replacement
    assert.equal(report.originalToProposed[keyRemoved], null); // original removed→null
    assert.equal(Object.prototype.hasOwnProperty.call(report.originalToProposed, keyAdded), false); // added not included
    assert.ok(report.added.includes(keyAdded));
    assert.ok(report.addedItems.some(it => itemKey('zh-idioms', it) === keyAdded)); // no source invention; only proposed items
    assert.ok(report.removedNet.includes(keyRemoved));
    assert.equal(report.removedNet.includes(keyAdded), false);
    assert.ok(report.replaced.some(r => r.from === keyB && r.to === keyRenamed));
    assert.ok(report.movedUp.includes(keyA));
    assert.ok(report.movedDown.some(m => (m.key === keyB) || m === keyB));
    assert.deepEqual(report.sourceShortfall, [{ cell: 'L1', reason: 'no verified source' }]);
    assert.equal(report.sourceShortfallReason, 'no verified source');
    assert.equal(report.partial_progress, true);
    assert.equal(report['all_cells_meet_B+'], false);
    assert.equal(report.status, 'partial_progress');

    // per-level wrapper `{ items }`, aliases + sliceTo options
    report = makeDiffReport('zh-idioms', { items: original }, { items: original }, {
        levelNumber: 4,
        originalSliceTo: 10,
        proposedSliceTo: 12,
        oldSliceTo: 10,
        newSliceTo: 12,
        minRequired: 0,
        source_shortfall: [{ reason: 'x' }],
        unverified_keep: [{ key: keyA }],
    });
    assert.equal(report.level, 4);
    assert.equal(report.oldCount, original.length);
    assert.equal(report.newCount, original.length);
    assert.equal(report.oldSliceTo, 10);
    assert.equal(report.newSliceTo, 12);
    assert.equal(report.originalSliceTo, 10);
    assert.equal(report.proposedSliceTo, 12);
    assert.equal(report.partial_progress, true);
    assert.equal(report.sourceShortfall.length, 1);
    assert.equal(report.unverifiedKeep.length, 1);
});

test('item identity: makeDiffReport minRequired reads BPLUS_MINIMA[topicId][level-1] or oldCount; meetsMin + conditions', () => {
    const topicId = 'zh-idioms';
    const level = 1;
    const expectedMin = BPLUS_MINIMA[topicId][level - 1]; // 50
    const original = [clone(REALISTIC['zh-idioms'])];
    const proposed = clone(original);

    let report = makeDiffReport(topicId, original, proposed, { level }); // no explicit minRequired
    assert.equal(report.minRequired, expectedMin);
    assert.equal(report.meetsMin, false); // proposed shorter than B+
    assert.equal(report.sourceShortfallReason, 'minRequired not met; verified source insufficient or not proven');
    assert.ok(report.sourceShortfall.some(s => (s.neededCount || s.minRequired) === expectedMin));
    assert.equal(report.partial_progress, true);
    assert.equal(report['all_cells_meet_B+'], false);

    // `minRequired` explicit wins
    report = makeDiffReport(topicId, original, proposed, { level, minRequired: 1 });
    assert.equal(report.minRequired, 1);
    assert.equal(report.meetsMin, true);

    // per-level array index
    report = makeDiffReport(topicId, original, proposed, { level: 2, minRequired: BPLUS_MINIMA[topicId] });
    assert.equal(report.minRequired, BPLUS_MINIMA[topicId][1]); // full per-level table selects level-1

    // unknown topic + no minRequired → oldCount
    report = makeDiffReport('unknown-topic', original, proposed, { level: 3 });
    assert.equal(report.minRequired, original.length);
    assert.equal(report.meetsMin, true); // no-shrink + count meets oldCount; not a whole-topic claim
    assert.equal(report['all_cells_meet_B+'], false);

    // no shrink + issues + allCellsChecked gate
    report = makeDiffReport(topicId, original, proposed, { level, minRequired: 1, allCellsChecked: true });
    assert.equal(report.meetsMin, true);
    assert.equal(report.partial_progress, false);
    assert.equal(report['all_cells_meet_B+'], true); // only when full scope checked + no issues + meetsMin + no shrink
    assert.equal(report.allCellsMeetBPlus, true);
    assert.equal(report.status, 'all_cells_meet_B+');

    // shrink blocks
    report = makeDiffReport(topicId, [aSample(), bSample()], [aSample()], { level, minRequired: 1, allCellsChecked: true });
    assert.equal(report.oldCount, 2);
    assert.equal(report.newCount, 1);
    assert.equal(report.partial_progress, true);
    assert.equal(report['all_cells_meet_B+'], false);

    function aSample() { return { text: '甲乙丙丁', pinyin: 'jiǎ yǐ bǐng dīng', meaning: 'x', emoji: '' }; }
    function bSample() { return { text: '春夏秋冬', pinyin: 'chūn xià qiū dōng', meaning: 'x', emoji: '' }; }
});

test('item identity: duplicate original keys match 1:1; counts honest; no kept+removed contradiction; extras added', () => {
    const duplicate = { ...clone(REALISTIC['zh-idioms']), text: 'dup', pinyin: 'dup-pinyin', meaning: 'duplicate synthetic test' };
    const key = itemKey('zh-idioms', duplicate);

    // dup×2 → dup×2
    let report = makeDiffReport('zh-idioms', [clone(duplicate), clone(duplicate)], [clone(duplicate), clone(duplicate)], { level: 1, minRequired: 0 });
    assert.equal(report.oldCount, 2);
    assert.equal(report.newCount, 2);
    assert.equal(report.kept.filter(k => k === key).length, 2); // per-occurrence count, not silently collapsed
    assert.equal(report.kept.includes(key), true);
    assert.equal(report.removedNet.includes(key), false); // never key in both `kept` + `removedNet`
    assert.equal(report.removedNetOccurrences.length, 0);
    assert.equal(report.added.includes(key), false);
    assert.equal(report.added.length, 0);
    assert.deepEqual(report.replaced, []);
    assert.equal(report.originalToProposed[key], key); // map keyed by stable key; duplicates match only 1:1
    assert.equal(report['original→proposed'][key], key);
    assert.equal(report.removedNet.filter(k => k === key).length, 0);
    assert.equal(report.added.filter(k => k === key).length + report.kept.filter(k => k === key).length + report.replaced.filter(r => r.from === key).length, 2);

    // dup×1 → dup×2: matching original + unmatched extra proposed occurrence → `added`; no removed
    report = makeDiffReport('zh-idioms', [clone(duplicate)], [clone(duplicate), clone(duplicate)], { level: 1, minRequired: 0 });
    assert.equal(report.oldCount, 1);
    assert.equal(report.newCount, 2);
    assert.equal(report.kept.filter(k => k === key).length, 1);
    assert.equal(report.added.filter(k => k === key).length, 1);
    assert.equal(report.added.length, 1);
    assert.equal(report.removedNet.includes(key), false);
    assert.equal(report.originalToProposed[key], key);
    assert.equal(report.addedItems.length, 1);

    // dup×2 → dup×1: one matching + unmatched extra original; raw per-occurrence removal preserved, key-level `removedNet` disjoint
    report = makeDiffReport('zh-idioms', [clone(duplicate), clone(duplicate)], [clone(duplicate)], { level: 1, minRequired: 0 });
    assert.equal(report.oldCount, 2);
    assert.equal(report.newCount, 1);
    assert.equal(report.kept.filter(k => k === key).length, 1);
    assert.equal(report.removedNetOccurrences.filter(k => k === key).length, 1); // honest per-occurrence
    assert.equal(report.removedNetCount, 1);
    assert.equal(report.removedNet.includes(key), false); // key already `kept`; `removedNet` key-disjoint output
    assert.equal(report.originalToProposed[key], key); // keyed map can't encode both matching + extra occurrence; not `key→null`
    assert.equal(report.added.length, 0);
});

test('item identity: makeDiffReport canonicalizes alias topicId before B+ minima lookup', () => {
    const sample = clone(REALISTIC['zh-chars']);
    const level = 8;
    const aliasReport = makeDiffReport('chars', [sample], [sample], { level, allCellsChecked: true });
    assert.equal(aliasReport.minRequired, BPLUS_MINIMA['zh-chars'][level - 1]);
    assert.equal(aliasReport.minRequired, 2199); // accepted `zh-chars` Level8 floor; alias can't fall back to oldCount=1
    assert.equal(aliasReport.meetsMin, false);
    assert.equal(aliasReport['all_cells_meet_B+'], false);
    assert.notEqual(aliasReport.minRequired, aliasReport.oldCount); // `minRequired` not alias-lowered

    const canonicalReport = makeDiffReport('zh-chars', [sample], [sample], { level });
    assert.equal(aliasReport.minRequired, canonicalReport.minRequired);

    for (const [alias, canonical, sampleKey] of [
        ['idioms', 'zh-idioms', 'zh-idioms'],
        ['words', 'zh-words', 'zh-words'],
        ['phrases', 'zh-phrases', 'zh-phrases'],
        ['poems', 'zh-poems', 'zh-poems'],
        ['synonyms', 'zh-synonyms', 'zh-synonyms'],
        ['antonyms', 'zh-antonyms', 'zh-antonyms'],
        ['sentences', 'en-sentences', 'en-sentences'],
        ['dialogues', 'en-dialogues', 'en-dialogues'],
    ]) {
        const item = clone(REALISTIC[sampleKey] || { text: 'x' });
        const aliasMin = makeDiffReport(alias, [item], [item], { level: 1 }).minRequired;
        const canonicalMin = makeDiffReport(canonical, [item], [item], { level: 1 }).minRequired;
        assert.equal(aliasMin, canonicalMin, `${alias}→${canonical}`);
    }
});

test('item identity: makeDiffReport conservative unmatched + equal count + no remove+add reclassification of shrinkage + no source invention', () => {
    const original = [
        { text: '甲乙丙丁', pinyin: 'jiǎ yǐ bǐng dīng', meaning: 'x', emoji: '' },
        { text: '春夏秋冬', pinyin: 'chūn xià qiū dōng', meaning: 'x', emoji: '' },
    ];
    const proposed = [
        { text: '金木水火', pinyin: 'jīn mù shuǐ huǒ', meaning: 'x', emoji: '' },
        { text: '山河大地', pinyin: 'shān hé dà dì', meaning: 'x', emoji: '' },
    ];
    const report = makeDiffReport('zh-idioms', original, proposed, { level: 1, minRequired: 0 });
    // Unmatched original + unmatched proposed of equal count can't prove replacement.
    assert.deepEqual(report.replaced, []); // unless replacements supplied
    assert.equal(report.added.length, proposed.length);
    assert.equal(report.removedNet.length, original.length);
    assert.equal(report.oldCount, original.length); // no shrinking check needs no `remove-net`+added reclassification
    assert.equal(report.newCount, proposed.length); // counts equal in this test
    assert.ok(report.originalToProposed);
    // Original removed→null; added not included in original→proposed.
    for (const it of original) assert.equal(report.originalToProposed[itemKey('zh-idioms', it)], null);
    for (const it of proposed) assert.equal(Object.prototype.hasOwnProperty.call(report.originalToProposed, itemKey('zh-idioms', it)), false);

    // shrink scenario cannot be hidden by remove-net+added if output counts shrink
    const shrink = makeDiffReport('zh-idioms', original, proposed.slice(0, 1), { level: 1, minRequired: 0 });
    assert.equal(shrink.newCount < shrink.oldCount, true);
    assert.equal(shrink.partial_progress, true);
    assert.equal(shrink.noShrink, false);
    assert.ok(shrink.factualFindings.some(f => /shrink/i.test(typeof f === 'string' ? f : JSON.stringify(f))));
});

test('item identity: makeTopicDiffReport per-level arrays + per-level {original,proposed}; summary + no accumulative inference', () => {
    const a = clone(REALISTIC['zh-synonyms']);
    const b = { ...clone(REALISTIC['zh-synonyms']), left: '小', right: '微' };
    const c = { ...clone(REALISTIC['zh-synonyms']), left: '快', right: '疾' };

    const report = makeTopicDiffReport('zh-synonyms', [
        { original: [a], proposed: [a], sourceShortfall: [{ cell: 'L1', reason: 'x' }] },
        { original: [a, b], proposed: [a, b], originalSliceTo: 1, proposedSliceTo: 3 },
        [a, b, c], // per-level arrays treated as unchanged per-level snapshot unless pair shape supplied
    ], { minRequired: [0, 0, 0] });

    assert.equal(report.topicId, 'zh-synonyms');
    assert.equal(report.topic, 'zh-synonyms');
    assert.equal(report.levels.length, 3);
    assert.deepEqual(report.perLevel, report.levels);
    assert.deepEqual(report.levels.map(lv => lv.level), [1, 2, 3]);
    assert.equal(report.levels[0].sourceShortfall.length, 1);
    assert.equal(report.levels[1].oldSliceTo, 1);
    assert.equal(report.levels[1].newSliceTo, 3);
    assert.equal(report.levels[2].oldCount, 3);
    assert.equal(report.levels[2].newCount, 3);
    assert.equal(report.partial_progress, true);
    assert.equal(report['all_cells_meet_B+'], false);
    assert.equal(report.status, 'partial_progress');
    // No accumulative level move inference from order inside one level or across per-level slices unless explicit.
    assert.deepEqual(report.levels[0].movedUp, []);
    assert.deepEqual(report.levels[0].movedDown, []);
    assert.deepEqual(report.movedUp.filter(m => (m.inferred === true)), []);

    // per-level original/proposed keys + items aliases
    const keyed = makeTopicDiffReport('en-words', [
        { originalItems: [REALISTIC['en-words']], proposedItems: [REALISTIC['en-words']], minRequired: 0 },
    ]);
    assert.equal(keyed.levels[0].oldCount, 1);
    assert.equal(keyed.levels[0].newCount, 1);
});


test('item identity: id-less dialogue replacement + removal keys normalize literal newlines; id keys still match', () => {
    // id-less `en-dialogues`: identity is scene + ordered turns, not invented `id`.
    const original = {
        scene: 'Greeting\nMorning', // literal newline in scene; no `id`
        text: 'Greeting\nMorning', // `scene==text`
        emoji: '🤝',
        turns: [
            { speaker: 'A', text: 'Hello\nthere', zh: '你好' },
            { speaker: 'B', text: 'Good\nmorning', zh: '早上好' },
        ],
    };
    const proposed = {
        ...clone(original),
        turns: [
            { speaker: 'A', text: 'Hello again', zh: '你好' },
            { speaker: 'B', text: 'Good morning', zh: '早上好' },
        ],
    };
    const originalKey = itemKey('en-dialogues', original);
    const proposedKey = itemKey('en-dialogues', proposed);
    assert.ok(originalKey.includes(' ')); // literal `\n` in caller fields was normalized to matching spaces
    assert.equal(originalKey.includes('\n'), false);

    // caller-supplied key contains literal `\n`; `mappingKey` + `normKey` + `dialogueKey` normalize consistently
    const fromKeyWithLiteralNewline = originalKey.replace(' ', '\n');
    assert.ok(fromKeyWithLiteralNewline.includes('\n'));
    const report = makeDiffReport('en-dialogues', [original], [proposed], {
        level: 1,
        minRequired: 0,
        replacements: [{ from: fromKeyWithLiteralNewline, to: proposedKey, reason: 'id-less replacement key newline normalization' }],
    });
    assert.equal(report.originalToProposed[originalKey], proposedKey);
    assert.equal(report['original→proposed'][originalKey], proposedKey);
    assert.equal(report.originalToProposed[originalKey] === originalKey, false);
    assert.ok(report.replaced.some(r => r.from === originalKey && r.to === proposedKey));
    assert.equal(report.replaced.filter(r => r.from === originalKey && r.to === proposedKey).length, 1);
    assert.equal(report.added.includes(proposedKey), false); // replacement target consumed, not `remove-net` + `added`
    assert.equal(report.removedNet.includes(originalKey), false);

    // `removed` keys with literal newlines use same normalization; id-less key must match actual generated `dialogueKey`.
    const removedOnlyOriginal = clone(original);
    const removedOnlyKey = itemKey('en-dialogues', removedOnlyOriginal);
    const removedReport = makeDiffReport('en-dialogues', [removedOnlyOriginal], [], {
        level: 1,
        minRequired: 0,
        removed: [removedOnlyKey.replace(' ', '\n')],
    });
    assert.equal(removedReport.originalToProposed[removedOnlyKey], null);
    assert.ok(removedReport.removedNetOccurrences.includes(removedOnlyKey));

    // id-based keys still work (no regression for shipped `en-dialogues` ids like `d01-01`).
    const idBased = { ...clone(REALISTIC['en-dialogues']), id: 'd01-01' };
    const idReplacement = { ...clone(idBased), scene: 'Changed scene' };
    const idFrom = itemKey('en-dialogues', idBased);
    const idTo = itemKey('en-dialogues', idReplacement);
    const idReport = makeDiffReport('en-dialogues', [idBased], [idReplacement], {
        level: 1,
        minRequired: 0,
        replacements: [{ from: idFrom, to: idTo }],
    });
    assert.equal(idFrom, 'd01-01');
    assert.equal(idReport.originalToProposed[idFrom], idTo);
    assert.ok(idReport.replaced.some(r => r.from === idFrom && r.to === idTo));
});


test('item identity: makeTopicDiffReport bare 2-element arrays stay per-level; explicit array-pair flag; deterministic keyed sorting', () => {
    const a = clone(REALISTIC['en-words']);
    const b = { ...clone(REALISTIC['en-words']), text: 'dog' };

    // bare 2-element array = one per-level array containing two items, not `[original,proposed]`
    const bare = makeTopicDiffReport('en-words', [[a, b]], { minRequired: [0] });
    assert.equal(bare.levels.length, 1);
    assert.equal(bare.levels[0].oldCount, 2);
    assert.equal(bare.levels[0].newCount, 2); // not `original=[]` + `proposed=[a,b]`
    assert.ok(bare.levels[0].kept.includes(itemKey('en-words', a)));
    assert.ok(bare.levels[0].kept.includes(itemKey('en-words', b)));

    // two per-level arrays remain two levels
    const twoLevels = makeTopicDiffReport('en-words', [[a], [a, b]], { minRequired: [0, 0] });
    assert.equal(twoLevels.levels.length, 2);
    assert.equal(twoLevels.levels[0].oldCount, 1);
    assert.equal(twoLevels.levels[1].oldCount, 2);

    // explicit flag permits `[original,proposed]` per level
    const explicitPair = makeTopicDiffReport('en-words', [[[a], [a, b]]], { minRequired: [0], levelArrayPairs: true });
    assert.equal(explicitPair.levels.length, 1);
    assert.equal(explicitPair.levels[0].oldCount, 1);
    assert.equal(explicitPair.levels[0].newCount, 2);
    assert.ok(explicitPair.levels[0].added.includes(itemKey('en-words', b)));
    assert.equal(explicitPair.levels[0].added.length, 1);

    // keyed per-level object: numeric keys numeric sort; equal numeric keys + nonnumeric keys lexicographic; deterministic
    const keyed = makeTopicDiffReport('en-words', {
        '10': { original: [a], proposed: [a], levelName: '10', minRequired: 0 },
        '2': { original: [a], proposed: [a], levelName: '2', minRequired: 0 },
        'foo': { original: [a], proposed: [a], levelName: 'foo', minRequired: 0 },
        '1': { original: [a], proposed: [a], levelName: '1', minRequired: 0 },
        'L1': { original: [a], proposed: [a], levelName: 'L1', minRequired: 0 },
        'alpha': { original: [a], proposed: [a], levelName: 'alpha', minRequired: 0 },
        '02': { original: [a], proposed: [a], levelName: '02', minRequired: 0 },
        'Beta': { original: [a], proposed: [a], levelName: 'Beta', minRequired: 0 },
    });
    assert.deepEqual(keyed.levels.map(lv => lv.levelName), [
        '1',   // numeric 1
        '02',  // numeric 2 + lexicographic tie `02`
        '2',   // numeric 2 + lexicographic tie `2`
        '10',  // numeric 10
        'Beta', // lexicographic nonnumeric
        'L1',
        'alpha',
        'foo',
    ]);
});


test('item identity: F8 per-level array with two array elements stays per-level without explicit array-pair flag', () => {
    const a = clone(REALISTIC['en-words']);
    const b = { ...clone(REALISTIC['en-words']), text: 'dog' };
    const original = [a]; // two elements inside a per-level array are both arrays; not `[original,proposed]` unless flagged
    const proposed = [a, b];
    const perLevelArrayWithTwoArrayElements = [original, proposed]; // per-level array whose 2 elements are both arrays

    // A single per-level array `[originalArray,proposedArray]` passed WITHOUT flag remains per-level, not pair.
    const blockedPairForm = makeTopicDiffReport('en-words', [perLevelArrayWithTwoArrayElements], { minRequired: [0] });
    assert.equal(blockedPairForm.levels.length, 1);
    assert.equal(blockedPairForm.levels[0].oldCount, perLevelArrayWithTwoArrayElements.length); // per-level counts 2 array elements, not `[original,proposed]`
    assert.equal(blockedPairForm.levels[0].newCount, perLevelArrayWithTwoArrayElements.length);
    assert.notEqual(blockedPairForm.levels[0].oldCount, original.length); // would differ if `[original,proposed]` pair had been inferred
    // Contrast with explicitly flagged pair below: oldCount/newCount would become `original.length` + `proposed.length`.

    // Bare per-level arrays + two levels remain separate levels without flag.
    const bareTwoLevels = makeTopicDiffReport('en-words', [[a], [a, b]], { minRequired: [0, 0] });
    assert.equal(bareTwoLevels.levels.length, 2);
    assert.equal(bareTwoLevels.levels[0].oldCount, 1);
    assert.equal(bareTwoLevels.levels[1].oldCount, 2);
    assert.equal(bareTwoLevels.levels[1].newCount, 2);

    // Same shape + explicit flag = pair; proves gate is `arrayPairForm &&`, not shape alone.
    const allowedPairForm = makeTopicDiffReport('en-words', [perLevelArrayWithTwoArrayElements], { minRequired: [0], levelArrayPairs: true });
    assert.equal(allowedPairForm.levels.length, 1);
    assert.equal(allowedPairForm.levels[0].oldCount, original.length);
    assert.equal(allowedPairForm.levels[0].newCount, proposed.length);
    assert.notEqual(allowedPairForm.levels[0].oldCount, blockedPairForm.levels[0].oldCount); // `newCount` can match incidentally; `oldCount` proves gate
});
