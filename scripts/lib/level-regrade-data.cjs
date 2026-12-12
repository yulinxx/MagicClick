'use strict';

/**
 * MagicClick B+ per-level regrading — shared policy constants + read-only baseline snapshots.
 *
 * Scope: shipped `zh` + `en` topics only. Exempt topics remain byte-identical.
 * Nothing in this module writes to the repository or regenerates data.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const HIGHEST_NAME = '探索';
const GRADE_CEILING = '高中';

/** Topic ids exempt from B+ regrading; byte-identical. */
const EXEMPT_TOPICS = Object.freeze([
    'zh-pinyin',
    'en-alphabet',
    'zh-numbers',
    'zh-math',
    'zh-math-mul',
    'zh-math-daily',
    'zh-math-review',
    // Number / digit / letter / multiplication-table schemes + 九九乘法表:
    // no other numeric, digit, letter, or multiplication-table topics are in scope.
]);

/** Non-exempt shipped zh + en topics. Hidden topics are included. */
const NON_EXEMPT_TOPICS = Object.freeze([
    // Chinese
    'zh-chars',
    'zh-words',
    'zh-antonyms',
    'zh-synonyms',
    'zh-idioms',
    'zh-phrases',
    'zh-poems',
    'zh-word-pairs',
    // English
    'en-words',
    'en-sentences',
    'en-word-pairs',
    'en-dialogues',
    'en-common',
]);

/** Accumulative `sliceTo` topics; `count=sliceTo`; shared pools. */
const ACCUMULATIVE_TOPICS = Object.freeze([
    'zh-chars',
    'zh-words',
    'zh-antonyms',
    'zh-synonyms',
    'zh-idioms',
    'zh-phrases',
    'zh-poems',
    'en-common',
]);

/** Independent per-level-file topics. */
const INDEPENDENT_TOPICS = Object.freeze([
    'zh-word-pairs',
    'en-words',
    'en-sentences',
    'en-word-pairs',
    'en-dialogues',
]);

/**
 * Accepted B+ per-level numeric minima (Round4 verbatim).
 * `min` values are lower bounds, not exact targets; no numeric target reduction.
 * Source insufficiency marks `source_shortfall`, never lowers `minRequired`.
 */
const BPLUS_MINIMA_EXPLICIT = {
    'zh-idioms': [50, 90, 120, 150, 180, 210, 240, 270, 290, 320],
    'zh-synonyms': [50, 90, 120, 150, 180, 210, 240, 270, 290, 320],
    'zh-antonyms': [50, 90, 120, 150, 180, 210, 240, 270, 290, 320],
    'zh-phrases': [50, 90, 120, 150, 180, 210, 240, 270, 290, 320],
    'zh-poems': [12, 18, 24, 30, 36, 42, 48, 54, 60, 72],
    'zh-word-pairs': [60, 60, 60, 60, 60, 60, 60, 60, 60, 60],
    'en-sentences': [24, 24, 24, 24, 32, 32, 32, 32, 32, 32],
    'en-word-pairs': [24, 24, 24, 24, 24, 24, 24, 24, 24, 24],
    'en-dialogues': [24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24],
    // Preserve + no shrink; verified top adds may increase. Current baseline is the floor.
    'zh-chars': null,
    'zh-words': null,
    'en-words': null,
    'en-common': null,
};

function cloneArray(value) {
    return Array.isArray(value) ? value.map(n => Number(n) || 0) : [];
}

function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
    return value;
}

function readJsonFile(file) {
    const bytes = fs.readFileSync(file);
    const raw = bytes.toString('utf8');
    const entry = {
        path: file,
        raw,
        bytes,
        sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        size: bytes.length,
        value: null,
        jsonError: null,
    };
    try {
        entry.value = JSON.parse(raw);
    } catch (err) {
        entry.jsonError = err.message;
    }
    return entry;
}

function walkDataFiles(dir, root, files) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
            walkDataFiles(full, root, files);
        } else if (ent.isFile() && ent.name.endsWith('.json')) {
            const repoRel = path.relative(root, full).split(path.sep).join('/');
            files[repoRel] = readJsonFile(full);
            files[repoRel].path = repoRel;
        }
    }
}

function topicId(lang, key, topic) {
    return topic.id || `${lang}-${key}`;
}

function iterateTopics(manifest) {
    const out = [];
    const languages = (manifest && manifest.languages) || {};
    for (const [lang, langObj] of Object.entries(languages)) {
        const topics = (langObj && langObj.topics) || {};
        for (const [key, topic] of Object.entries(topics)) {
            if (!topic || typeof topic !== 'object') continue;
            out.push({ id: topicId(lang, key, topic), lang, key, topic });
        }
    }
    return out;
}

function asInt(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function collectCounts(manifest) {
    const counts = {};
    const totals = {};
    const slices = {};
    for (const { id, topic } of iterateTopics(manifest)) {
        const levels = Array.isArray(topic.levels) ? topic.levels : [];
        counts[id] = levels.map(lv => asInt(lv && lv.count, 0));
        totals[id] = asInt(topic.totalItems, 0);
        slices[id] = levels.map(lv => (lv && lv.sliceTo != null ? asInt(lv.sliceTo, 0) : null));
    }
    return { counts, totals, slices };
}

function normalizeRepoDataFile(file) {
    let p = String(file || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!p) return '';
    if (p.startsWith('data/')) return p;
    return `data/${p.replace(/^\/+/, '')}`;
}

function createBaseline(repoRoot) {
    const root = path.resolve(repoRoot || REPO_ROOT);
    const dataDir = path.join(root, 'data');
    const manifestPath = path.join(dataDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`createBaseline: missing ${path.join('data', 'manifest.json')} under ${root}`);
    }

    const manifest = readJsonFile(manifestPath).value;
    if (!manifest || typeof manifest !== 'object') {
        throw new Error(`createBaseline: invalid JSON in ${manifestPath}`);
    }

    /** All shipped data JSON keyed by repo-relative `data/...` paths; raw bytes + recursive JSON value. */
    const files = {};
    walkDataFiles(dataDir, root, files);

    const { counts, totals, slices } = collectCounts(manifest);

    return {
        repoRoot: root,
        manifest,
        files,
        counts,
        totals,
        slices,
        snapshotDir: null,
    };
}

function readGitStatus(root) {
    try {
        return execFileSync('git', ['status', '--porcelain'], {
            cwd: root,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    } catch {
        return '';
    }
}

/**
 * Copy repo `data/` into a temp directory + record `git status`.
 * Read-only for repo; no checkout/reset/restore/clean; no other repo `docs`/`scripts` copied.
 */
function snapshot(repoRoot) {
    const root = path.resolve(repoRoot || REPO_ROOT);
    const snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'magicclick-regrade-'));
    const snapshotDataDir = path.join(snapshotDir, 'data');
    fs.mkdirSync(snapshotDataDir, { recursive: true });

    const sourceDataDir = path.join(root, 'data');
    if (fs.existsSync(sourceDataDir)) {
        fs.cpSync(sourceDataDir, snapshotDataDir, { recursive: true, force: true });
    }

    return {
        snapshotDir,
        dataDir: snapshotDataDir,
        repoRoot: root,
        gitStatus: readGitStatus(root),
        baseline: createBaseline(root),
    };
}

// --- Immutable Task-1 floor. Never re-read live `data/` at module require time. ---
const FROZEN_BASELINE_PATH = path.join(__dirname, 'level-regrade-baseline.json');

function failFrozenBaseline(message) {
    throw new Error(`Invalid level-regrade baseline fixture ${FROZEN_BASELINE_PATH}: ${message}`);
}

function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
}

function isNonNegativeInteger(value) {
    return Number.isInteger(value) && value >= 0;
}

function readFrozenBaselineFixture() {
    let fixture;
    try {
        fixture = JSON.parse(fs.readFileSync(FROZEN_BASELINE_PATH, 'utf8'));
    } catch (err) {
        failFrozenBaseline(`cannot read/parse JSON: ${err.message}`);
    }

    if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) failFrozenBaseline('root must be an object');
    if (fixture.version == null || fixture.version === '') failFrozenBaseline('missing `version`');
    if (fixture.capturedFrom !== 'data/manifest.json') failFrozenBaseline('`capturedFrom` must be `data/manifest.json`');
    if (typeof fixture.note !== 'string' || !fixture.note.trim()) failFrozenBaseline('missing `note`');
    if (!/immutable/i.test(fixture.note)) failFrozenBaseline('`note` must mark this fixture immutable');

    if (!fixture.counts || typeof fixture.counts !== 'object' || Array.isArray(fixture.counts)) failFrozenBaseline('`counts` must be an object');
    if (!fixture.slices || typeof fixture.slices !== 'object' || Array.isArray(fixture.slices)) failFrozenBaseline('`slices` must be an object');
    if (!fixture.totals || typeof fixture.totals !== 'object' || Array.isArray(fixture.totals)) failFrozenBaseline('`totals` must be an object');

    const requiredIds = [...NON_EXEMPT_TOPICS, ...EXEMPT_TOPICS];
    for (const id of requiredIds) {
        if (!hasOwn(fixture.counts, id)) failFrozenBaseline(`\`counts.${id}\` missing`);
        if (!hasOwn(fixture.slices, id)) failFrozenBaseline(`\`slices.${id}\` missing`);
        if (!hasOwn(fixture.totals, id)) failFrozenBaseline(`\`totals.${id}\` missing`);
    }

    for (const id of Object.keys(fixture.counts)) {
        const levelCounts = fixture.counts[id];
        const levelSlices = fixture.slices[id];
        if (!Array.isArray(levelCounts)) failFrozenBaseline(`\`counts.${id}\` must be an array`);
        if (!Array.isArray(levelSlices)) failFrozenBaseline(`\`slices.${id}\` must be an array`);
        if (levelCounts.length !== levelSlices.length) failFrozenBaseline(`\`counts.${id}\`.length != \`slices.${id}\`.length`);
        for (let i = 0; i < levelCounts.length; i++) {
            if (!isNonNegativeInteger(levelCounts[i])) failFrozenBaseline(`\`counts.${id}[${i}]\` must be a non-negative integer`);
            const sliceTo = levelSlices[i];
            if (sliceTo !== null && !isNonNegativeInteger(sliceTo)) failFrozenBaseline(`\`slices.${id}[${i}]\` must be null or non-negative integer`);
        }
        if (!hasOwn(fixture.slices, id)) failFrozenBaseline(`\`slices.${id}\` missing`);
        if (!hasOwn(fixture.totals, id)) failFrozenBaseline(`\`totals.${id}\` missing`);
        if (!isNonNegativeInteger(fixture.totals[id])) failFrozenBaseline(`\`totals.${id}\` must be a non-negative integer`);
    }

    // Capture-time details let malformed fixtures fail even before any regrading consumer runs.
    const captureTopicIds = Array.isArray(fixture.captureTopicIds) ? fixture.captureTopicIds : [];
    if (captureTopicIds.length !== SHIPPED_TOPIC_COUNT) failFrozenBaseline(`\`captureTopicIds\` must list all ${SHIPPED_TOPIC_COUNT} shipped topics`);
    for (const id of captureTopicIds) {
        if (!hasOwn(fixture.counts, id)) failFrozenBaseline(`capture topic \`${id}\` missing from counts`);
        if (!hasOwn(fixture.slices, id)) failFrozenBaseline(`capture topic \`${id}\` missing from slices`);
        if (!hasOwn(fixture.totals, id)) failFrozenBaseline(`capture topic \`${id}\` missing from totals`);
        if (!fixture.captureLevelCounts || typeof fixture.captureLevelCounts !== 'object') failFrozenBaseline('`captureLevelCounts` must be an object');
        const expectedLength = fixture.captureLevelCounts[id];
        if (!isNonNegativeInteger(expectedLength)) failFrozenBaseline(`\`captureLevelCounts.${id}\` missing/invalid`);
        if (fixture.counts[id].length !== expectedLength) failFrozenBaseline(`\`counts.${id}\`.length != capture level count`);
        if (fixture.slices[id].length !== expectedLength) failFrozenBaseline(`\`slices.${id}\`.length != capture level count`);
    }

    return deepFreeze(fixture);
}

const SHIPPED_TOPIC_COUNT = 16;
const FROZEN_BASELINE = readFrozenBaselineFixture();

// Currently shipped baseline floor; callers receive only deeply frozen clones.
// Fixture may also list non-shipped exempt ids for completeness, but those are not live baseline topics.
const shippedTopicIds = [...FROZEN_BASELINE.captureTopicIds];
const clonedCounts = Object.fromEntries(shippedTopicIds.map(id => [id, FROZEN_BASELINE.counts[id].slice()]));
const clonedSlices = Object.fromEntries(shippedTopicIds.map(id => [id, FROZEN_BASELINE.slices[id].slice()]));
const clonedTotals = Object.fromEntries(shippedTopicIds.map(id => [id, FROZEN_BASELINE.totals[id]]));

const CURRENT_BASELINE = {
    repoRoot: REPO_ROOT,
    manifest: {},
    files: {},
    counts: clonedCounts,
    totals: clonedTotals,
    slices: clonedSlices,
    snapshotDir: null,
    // Convenience aliases: per-topic arrays at top level + keyed views.
    perTopic: clonedCounts,
    byTopic: clonedCounts,
    currentBaseline: clonedCounts,
    currentTotal: clonedTotals,
    totalsByTopic: clonedTotals,
    totalItems: { ...clonedTotals },
};
for (const id of shippedTopicIds) CURRENT_BASELINE[id] = FROZEN_BASELINE.counts[id].slice();
deepFreeze(CURRENT_BASELINE);

const BPLUS_MINIMA_OBJ = {};
for (const id of NON_EXEMPT_TOPICS) {
    const explicit = BPLUS_MINIMA_EXPLICIT[id];
    if (Array.isArray(explicit)) {
        BPLUS_MINIMA_OBJ[id] = explicit.slice();
    } else if (hasOwn(BPLUS_MINIMA_EXPLICIT, id)) {
        // Preserve + no shrink; verified top additions can raise final counts, never lower this immutable Task-1 floor.
        BPLUS_MINIMA_OBJ[id] = FROZEN_BASELINE.counts[id].slice();
    } else {
        throw new Error(`No accepted B+ numeric table entry for non-exempt topic ${id}; refusing to invent targets`);
    }
}

const BPLUS_MINIMA = deepFreeze(BPLUS_MINIMA_OBJ);

const actualBplusKeys = Object.keys(BPLUS_MINIMA).sort();
const requiredBplusKeys = [...NON_EXEMPT_TOPICS].sort();
if (JSON.stringify(actualBplusKeys) !== JSON.stringify(requiredBplusKeys)) {
    throw new Error(`BPLUS_MINIMA keys ${actualBplusKeys.join(',')} != NON_EXEMPT_TOPICS ${requiredBplusKeys.join(',')}`);
}
for (const id of NON_EXEMPT_TOPICS) {
    if (!Array.isArray(BPLUS_MINIMA[id]) || BPLUS_MINIMA[id].length === 0) throw new Error(`BPLUS_MINIMA.${id} missing/empty`);
}

module.exports = {
    REPO_ROOT,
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
    // Pure helpers shared with validators + later per-topic tasks.
    cloneArray,
    collectCounts,
    iterateTopics,
    normalizeRepoDataFile,
};
