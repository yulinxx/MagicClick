'use strict';

/**
 * Pure no-shrink + exemption + per-level count guards for MagicClick B+ regrading.
 * No I/O, no data mutation, no regeneration.
 */

const { isDeepStrictEqual } = require('node:util');
const data = require('./level-regrade-data.cjs');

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
    collectCounts,
    iterateTopics,
    normalizeRepoDataFile,
} = data;

const ACCUMULATIVE_SET = new Set(ACCUMULATIVE_TOPICS);
const EXEMPT_SET = new Set(EXEMPT_TOPICS);
const NON_EXEMPT_SET = new Set(NON_EXEMPT_TOPICS);

function result(violations) {
    const list = violations || [];
    return {
        ok: list.length === 0,
        valid: list.length === 0,
        errors: list.map(v => v.message || String(v)),
        violations: list,
        failures: list,
    };
}

function violation(topicId, field, message, extras = {}) {
    return { topicId, field, message, ...extras };
}

function num(value) {
    if (value == null || value === '') return NaN;
    const n = Number(value);
    return Number.isFinite(n) ? n : NaN;
}

function int(value) {
    const n = num(value);
    return Number.isInteger(n) ? n : NaN;
}

function arr(value) {
    return Array.isArray(value) ? value : [];
}

function getManifest(input) {
    if (!input) return {};
    if (input.manifest && typeof input.manifest === 'object') return input.manifest;
    if (input.languages && typeof input.languages === 'object') return input;
    return {};
}

function snapshotParts(input) {
    const manifest = getManifest(input);
    const collected = collectCounts(manifest);
    return {
        manifest,
        counts: input && input.counts != null ? input.counts : collected.counts,
        totals: input && input.totals != null ? input.totals : collected.totals,
        slices: input && input.slices != null ? input.slices : collected.slices,
        files: input && input.files != null ? input.files : {},
    };
}

function findTopic(manifest, id) {
    for (const entry of iterateTopics(manifest)) {
        if (entry.id === id) return entry.topic;
    }
    return null;
}

function findTopicEntry(manifest, id) {
    for (const entry of iterateTopics(manifest)) {
        if (entry.id === id) return entry;
    }
    return null;
}

function allTopicIds(...parts) {
    const ids = new Set();
    for (const part of parts) {
        for (const id of Object.keys((part && part.counts) || {})) ids.add(id);
        for (const id of Object.keys((part && part.totals) || {})) ids.add(id);
        for (const id of Object.keys((part && part.slices) || {})) ids.add(id);
        for (const { id } of iterateTopics((part && part.manifest) || {})) ids.add(id);
    }
    return [...ids].sort();
}

function levelNumber(index) {
    return index + 1;
}

function reportDecrease(violations, { topicId, field, level = null, before, after, message }) {
    violations.push(violation(topicId, field, message, { level, before, after }));
}

function hasBaselineSnapshot(original, normalized) {
    if (original == null) return false;
    if (original.counts && typeof original.counts === 'object' && Object.keys(original.counts).length > 0) return true;
    if (original.totals && typeof original.totals === 'object' && Object.keys(original.totals).length > 0) return true;
    if (original.slices && typeof original.slices === 'object' && Object.keys(original.slices).length > 0) return true;
    if (original.manifest && typeof original.manifest === 'object' && iterateTopics(original.manifest).length > 0) return true;
    if (original.languages && typeof original.languages === 'object' && iterateTopics(original).length > 0) return true;
    if (normalized.counts && Object.keys(normalized.counts).length > 0) return true;
    if (normalized.totals && Object.keys(normalized.totals).length > 0) return true;
    if (normalized.slices && Object.keys(normalized.slices).length > 0) return true;
    return false;
}

function missingBeforeViolation() {
    return violation('*', 'before', 'validateNoShrink requires a non-missing `before` baseline snapshot; missing baseline cannot pass', {
        before: null,
        after: null,
    });
}

/** No shrinking any topic any level; `count`, `sliceTo`, `totalItems`; `finalCount>=currentBaseline`; `finalTotal>=currentTotal`. */
function validateNoShrink(before, after) {
    if (before == null) return result([missingBeforeViolation()]);
    const violations = [];
    const b = snapshotParts(before);
    if (!hasBaselineSnapshot(before, b)) return result([missingBeforeViolation()]);
    const a = snapshotParts(after);

    for (const topicId of allTopicIds(b, a)) {
        const bCounts = arr(b.counts && b.counts[topicId]);
        const aCounts = arr(a.counts && a.counts[topicId]);
        const bSlices = arr(b.slices && b.slices[topicId]);
        const aSlices = arr(a.slices && a.slices[topicId]);
        const bTotalRaw = b.totals ? b.totals[topicId] : undefined;
        const aTotalRaw = a.totals ? a.totals[topicId] : undefined;

        const afterTopic = findTopic(a.manifest, topicId);
        const beforeTopic = findTopic(b.manifest, topicId);
        const hasAfter =
            a.counts && Object.prototype.hasOwnProperty.call(a.counts, topicId)
                ? true
                : Boolean(afterTopic) || Boolean(a.totals && Object.prototype.hasOwnProperty.call(a.totals, topicId));

        if (!hasAfter) {
            violations.push(violation(topicId, 'topic', `${topicId}: topic removed or per-level data missing`, {
                before: beforeTopic || bCounts || bTotalRaw,
                after: null,
            }));
            // Continue field checks too; detailed failures are safe, silence isn't.
        }

        // totalItems no shrink.
        if (Number.isFinite(num(bTotalRaw))) {
            const beforeTotal = num(bTotalRaw);
            const afterTotal = num(aTotalRaw);
            if (!Number.isFinite(afterTotal) || afterTotal < beforeTotal) {
                reportDecrease(violations, {
                    topicId,
                    field: 'totalItems',
                    before: bTotalRaw,
                    after: aTotalRaw ?? null,
                    message: `${topicId}: totalItems ${String(aTotalRaw)} < currentTotal ${String(bTotalRaw)}`,
                });
            }
        }

        // per-level count no shrink + per-level removal.
        for (let i = 0; i < bCounts.length; i++) {
            const beforeValue = bCounts[i];
            const afterValue = i < aCounts.length ? aCounts[i] : undefined;
            const beforeN = num(beforeValue);
            const afterN = num(afterValue);
            if (!Number.isFinite(beforeN)) continue; // invalid baseline is for validateCounts; no false no-shrink claim.
            if (!Number.isFinite(afterN) || afterN < beforeN) {
                reportDecrease(violations, {
                    topicId,
                    field: 'count',
                    level: levelNumber(i),
                    before: beforeValue,
                    after: afterValue ?? null,
                    message: `${topicId} L${levelNumber(i)}: count ${String(afterValue ?? null)} < currentBaseline ${String(beforeValue)}`,
                });
            }
        }

        // per-level sliceTo no shrink for accumulative + any topic that has sliceTo.
        for (let i = 0; i < bSlices.length; i++) {
            const beforeValue = bSlices[i];
            if (beforeValue == null) continue;
            const afterValue = i < aSlices.length ? aSlices[i] : undefined;
            const beforeN = num(beforeValue);
            const afterN = num(afterValue);
            if (!Number.isFinite(beforeN)) continue;
            if (!Number.isFinite(afterN) || afterN < beforeN) {
                reportDecrease(violations, {
                    topicId,
                    field: 'sliceTo',
                    level: levelNumber(i),
                    before: beforeValue,
                    after: afterValue ?? null,
                    message: `${topicId} L${levelNumber(i)}: sliceTo ${String(afterValue ?? null)} < currentSliceTo ${String(beforeValue)}`,
                });
            }
        }
    }

    return result(violations);
}

// --- Exemptions ---------------------------------------------------------------

function fileMap(files) {
    return files || {};
}

function fileKeys(files) {
    if (files instanceof Map) return [...files.keys()];
    return Object.keys(fileMap(files));
}

function getFileEntry(files, key) {
    if (!files || !key) return null;
    if (files instanceof Map) {
        if (files.has(key)) return files.get(key);
        const alt = key.replace(/^data\//, '');
        if (files.has(alt)) return files.get(alt);
        if (files.has(`data/${alt}`)) return files.get(`data/${alt}`);
        return null;
    }
    if (Object.prototype.hasOwnProperty.call(files, key)) return files[key];
    const alt = key.replace(/^data\//, '');
    if (Object.prototype.hasOwnProperty.call(files, alt)) return files[alt];
    if (Object.prototype.hasOwnProperty.call(files, `data/${alt}`)) return files[`data/${alt}`];
    return null;
}

function bufferFromAny(value) {
    if (value == null) return null;
    if (Buffer.isBuffer(value)) return value;
    if (typeof value === 'string') return Buffer.from(value);
    if (value instanceof Uint8Array) return Buffer.from(value); // normalize cloned Buffer → Uint8Array + byte arrays
    if (Array.isArray(value)) {
        try { return Buffer.from(value); } catch { return null; }
    }
    if (value && typeof value === 'object') {
        if (value.type === 'Buffer' && Array.isArray(value.data)) {
            try { return Buffer.from(value.data); } catch { return null; }
        }
        if (Array.isArray(value.data)) {
            try { return Buffer.from(value.data); } catch { return null; }
        }
    }
    return null;
}

function rawBytes(file) {
    if (file == null) return null;
    if (typeof file === 'string' || Buffer.isBuffer(file) || file instanceof Uint8Array) return bufferFromAny(file);
    if (file.bytes != null) return bufferFromAny(file.bytes);
    if (file.raw != null) return bufferFromAny(file.raw);
    if (typeof file.content === 'string') return Buffer.from(file.content);
    if (typeof file.text === 'string') return Buffer.from(file.text);
    return null;
}

function valueState(file) {
    if (file == null) return { known: false, value: null };
    if (typeof file === 'string' || Buffer.isBuffer(file) || file instanceof Uint8Array) {
        try {
            const rawBuffer = typeof file === 'string' ? Buffer.from(file) : Buffer.from(file);
            return { known: true, value: JSON.parse(rawBuffer.toString('utf8')) };
        } catch {
            return { known: false, value: null };
        }
    }
    if (Object.prototype.hasOwnProperty.call(file, 'value')) return { known: true, value: file.value };
    const raw = rawBytes(file);
    if (raw) {
        try {
            return { known: true, value: JSON.parse(raw.toString('utf8')) };
        } catch {
            return { known: false, value: null };
        }
    }
    return { known: false, value: null };
}

function referencedFiles(topic) {
    const files = [];
    for (const lv of arr(topic && topic.levels)) {
        if (lv && lv.file) {
            const key = normalizeRepoDataFile(lv.file);
            if (key && !files.includes(key)) files.push(key);
        }
    }
    return files;
}

const FILE_PREFIXES = {
    'zh-pinyin': ['zh/pinyin_L', 'zh/pinyin_'],
    'zh-numbers': ['zh/numbers_L', 'zh/numbers_'],
    'zh-math': ['zh/math', 'zh/math_', 'zh/math-'],
    'zh-math-mul': ['zh/math-mul', 'zh/math_mul', 'zh/math-mul_', 'zh/math-mul-'],
    'zh-math-daily': ['zh/math-daily', 'zh/math_daily', 'zh/math-daily_', 'zh/math-daily-'],
    'zh-math-review': ['zh/math-review', 'zh/math_review', 'zh/math-review_', 'zh/math-review-'],
    'en-alphabet': ['en/alphabet_L', 'en/alphabet_'],
    'en-math': ['en/math', 'en/math_', 'en/math-'],
};

function exemptFilePrefixes(topicId) {
    const id = String(topicId || '').trim();
    const prefixes = new Set(FILE_PREFIXES[id] || []);
    if (!id) return [...prefixes];

    // Derive repo-file token prefixes from exempt ids, in addition to hardcoded known schemes.
    // e.g. en-alphabet→en/alphabet, zh-numbers→zh/numbers, zh-math-mul→zh/math-mul + zh/math_mul.
    const match = id.match(/^(zh|en)-(.+)$/);
    if (match) {
        const [, lang, token] = match;
        const base = `${lang}/${token}`;
        prefixes.add(base);
        prefixes.add(base.replace(/-/g, '_'));
        prefixes.add(`${base}_`);
        prefixes.add(`${base}-`);
        if (id === 'zh-math-mul') {
            prefixes.add('zh/math_mul');
            prefixes.add('zh/math-mul');
            prefixes.add('zh/math_mul_');
            prefixes.add('zh/math-mul_');
        }
    }

    if (id === '九九乘法表' || id === 'multiplication-table') {
        prefixes.add('zh/math_mul');
        prefixes.add('zh/math-mul');
        prefixes.add('zh/math-mul_');
        prefixes.add('zh/math_mul_');
    }

    return [...prefixes];
}

function relevantPrefixedFiles(topicId, beforeFiles, afterFiles) {
    const prefixes = exemptFilePrefixes(topicId);
    if (!prefixes.length) return [];
    const keys = new Set([...fileKeys(beforeFiles), ...fileKeys(afterFiles)]);
    const out = [];
    for (const key of keys) {
        const normalizedKey = String(key).replace(/\\/g, '/');
        const withoutData = normalizedKey.replace(/^data\//, '');
        if (prefixes.some(prefix => withoutData.startsWith(prefix))) {
            const repoKey = normalizedKey.startsWith('data/') ? normalizedKey : `data/${withoutData}`;
            out.push(repoKey);
        }
    }
    return out;
}

function checkExemptFile(violations, topicId, key, beforeFile, afterFile) {
    if (beforeFile == null && afterFile == null) return;

    if (beforeFile == null) {
        violations.push(violation(topicId, 'fileAdded', `${topicId}: exempt file added ${key}`, { file: key }));
        return;
    }
    if (afterFile == null) {
        violations.push(violation(topicId, 'fileMissing', `${topicId}: exempt file removed ${key}`, { file: key }));
        return;
    }

    // Byte-identical check. Normalize Buffer + Uint8Array + raw/cloned byte arrays + raw strings.
    // Check raw representation + stored bytes independently; fall back to sha256 only when no raw representation exists.
    let rawCompared = false;
    let rawChanged = false;

    const beforeRawRepresentation = typeof beforeFile.raw === 'string' || Buffer.isBuffer(beforeFile.raw) || beforeFile.raw instanceof Uint8Array || Array.isArray(beforeFile.raw)
        ? bufferFromAny(beforeFile.raw)
        : null;
    const afterRawRepresentation = typeof afterFile.raw === 'string' || Buffer.isBuffer(afterFile.raw) || afterFile.raw instanceof Uint8Array || Array.isArray(afterFile.raw)
        ? bufferFromAny(afterFile.raw)
        : null;
    if (beforeRawRepresentation && afterRawRepresentation) {
        rawCompared = true;
        rawChanged = rawChanged || !beforeRawRepresentation.equals(afterRawRepresentation);
    }

    const beforeStoredBytes = bufferFromAny(beforeFile.bytes);
    const afterStoredBytes = bufferFromAny(afterFile.bytes);
    if (beforeStoredBytes && afterStoredBytes) {
        rawCompared = true;
        rawChanged = rawChanged || !beforeStoredBytes.equals(afterStoredBytes);
    }

    if (!rawCompared && !(beforeRawRepresentation || afterRawRepresentation || beforeStoredBytes || afterStoredBytes)) {
        const beforeRaw = rawBytes(beforeFile);
        const afterRaw = rawBytes(afterFile);
        if (beforeRaw && afterRaw) {
            rawCompared = true;
            rawChanged = rawChanged || !beforeRaw.equals(afterRaw);
        } else if (beforeFile.sha256 && afterFile.sha256) {
            rawCompared = true;
            rawChanged = rawChanged || beforeFile.sha256 !== afterFile.sha256;
        }
    }

    if (rawChanged) {
        violations.push(violation(topicId, 'fileRaw', `${topicId}: exempt file raw bytes changed ${key}`, { file: key }));
    }

    // Recursive JSON value check independently of byte check.
    const beforeValue = valueState(beforeFile);
    const afterValue = valueState(afterFile);
    if (beforeValue.known && afterValue.known && !isDeepStrictEqual(beforeValue.value, afterValue.value)) {
        violations.push(violation(topicId, 'fileValue', `${topicId}: exempt recursive JSON value changed ${key}`, { file: key }));
    } else if (beforeValue.known !== afterValue.known) {
        violations.push(violation(topicId, 'fileValue', `${topicId}: exempt JSON readability changed ${key}`, { file: key }));
    }
}

/** Verify exempt topics + referenced files + relevant on-disk exempt files are recursive-JSON + raw-byte identical. */
function validateExemptions(before, after, exemptIds = EXEMPT_TOPICS) {
    const violations = [];
    const b = snapshotParts(before);
    const a = snapshotParts(after);
    const ids = [...(exemptIds || [])];

    for (const topicId of ids) {
        const beforeTopicEntry = findTopicEntry(b.manifest, topicId);
        const afterTopicEntry = findTopicEntry(a.manifest, topicId);
        const beforeTopic = beforeTopicEntry && beforeTopicEntry.topic;
        const afterTopic = afterTopicEntry && afterTopicEntry.topic;

        if (!beforeTopic && !afterTopic) {
            // Not shipped in this repo; still scan any relevant files supplied by caller.
        } else if (beforeTopic && !afterTopic) {
            violations.push(violation(topicId, 'topicRemoved', `${topicId}: exempt topic removed`));
        } else if (!beforeTopic && afterTopic) {
            violations.push(violation(topicId, 'topicAdded', `${topicId}: exempt topic added`));
        } else if (!isDeepStrictEqual(beforeTopic, afterTopic)) {
            violations.push(violation(topicId, 'topic', `${topicId}: exempt topic metadata/content recursively changed`, {
                before: beforeTopic,
                after: afterTopic,
            }));
        }

        const fileSet = new Set([
            ...referencedFiles(beforeTopic),
            ...referencedFiles(afterTopic),
            ...relevantPrefixedFiles(topicId, b.files, a.files),
        ]);

        for (const key of [...fileSet].sort()) {
            checkExemptFile(violations, topicId, key, getFileEntry(b.files, key), getFileEntry(a.files, key));
        }
    }

    return result(violations);
}

// --- validateCounts -----------------------------------------------------------

function checkLevelNumbers(violations, topicId, levels) {
    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i] || {};
        const level = levelNumber(i);
        const count = int(lv.count);
        if (!Number.isInteger(count) || count < 0) {
            violations.push(violation(topicId, 'count', `${topicId} L${level}: invalid count ${String(lv.count)}`, {
                level,
                before: null,
                after: lv.count ?? null,
            }));
        } else if (count === 0) {
            violations.push(violation(topicId, 'emptyLevel', `${topicId} L${level}: empty per-level content`, { level }));
        }

        if (lv.sliceTo != null) {
            const sliceTo = int(lv.sliceTo);
            if (!Number.isInteger(sliceTo) || sliceTo < 0) {
                violations.push(violation(topicId, 'sliceTo', `${topicId} L${level}: invalid sliceTo ${String(lv.sliceTo)}`, {
                    level,
                    after: lv.sliceTo,
                }));
            }
        }
    }
}

function checkAccumulative(violations, topicId, topic, levels) {
    let previousSliceTo = -1;
    let previousCount = -1;
    const totalItems = num(topic.totalItems);

    for (let i = 0; i < levels.length; i++) {
        const lv = levels[i] || {};
        const level = levelNumber(i);
        const count = num(lv.count);
        const sliceTo = num(lv.sliceTo);

        if (Number.isFinite(count)) {
            if (Number.isFinite(previousCount) && count < previousCount) {
                violations.push(violation(topicId, 'count', `${topicId} L${level}: count shrinks within accumulative topic`, { level }));
            }
            previousCount = count;
        }
        if (Number.isFinite(sliceTo)) {
            if (Number.isFinite(previousSliceTo) && sliceTo < previousSliceTo) {
                violations.push(violation(topicId, 'sliceTo', `${topicId} L${level}: sliceTo not monotonic`, { level }));
            }
            if (Number.isInteger(count) && count !== sliceTo) {
                violations.push(violation(topicId, 'count', `${topicId} L${level}: accumulative count != sliceTo`, { level }));
            }
            previousSliceTo = sliceTo;
        }
    }

    if (levels.length > 0) {
        const last = levels[levels.length - 1] || {};
        const lastSliceTo = num(last.sliceTo);
        if (Number.isFinite(lastSliceTo) && Number.isFinite(totalItems) && lastSliceTo !== totalItems) {
            violations.push(violation(topicId, 'totalItems', `${topicId}: highest sliceTo ${lastSliceTo} != totalItems ${totalItems}`));
        }
    }
}

function checkIndependent(violations, topicId, topic, levels) {
    let sum = 0;
    for (const lv of levels) sum += Math.max(0, num(lv && lv.count) || 0);
    const totalItems = num(topic.totalItems);
    if (Number.isFinite(totalItems) && sum !== totalItems) {
        violations.push(violation(topicId, 'totalItems', `${topicId}: per-level counts sum ${sum} != totalItems ${totalItems}`));
    }
}

function checkMinima(violations, topicId, levels, minima) {
    if (!minima) return;
    const required = minima[topicId];
    if (required == null) return;
    const reqArr = Array.isArray(required)
        ? required
        : typeof required === 'number'
            ? Array.from({ length: levels.length }, () => required)
            : [];

    for (let i = 0; i < levels.length; i++) {
        const minRequired = num(reqArr[i]);
        if (!Number.isFinite(minRequired)) continue;
        const currentlyFound = num((levels[i] || {}).count);
        if (!Number.isFinite(currentlyFound) || currentlyFound < minRequired) {
            violations.push(violation(topicId, 'minRequired', `${topicId} L${levelNumber(i)}: currentlyFound ${String(currentlyFound)} < minRequired ${minRequired}`, {
                level: levelNumber(i),
                minRequired,
                currentlyFound: Number.isFinite(currentlyFound) ? currentlyFound : null,
                before: minRequired,
                after: Number.isFinite(currentlyFound) ? currentlyFound : null,
                status: 'source_shortfall', // Q1: unmet cells are shortfall, not lowered targets.
                sourceShortfall: true,
            }));
        }
    }

    // If a caller supplies accepted per-level minima for a shorter / longer level scheme, report missing cells.
    if (reqArr.length > levels.length) {
        for (let i = levels.length; i < reqArr.length; i++) {
            const minRequired = num(reqArr[i]);
            if (!Number.isFinite(minRequired)) continue;
            violations.push(violation(topicId, 'minRequired', `${topicId} L${levelNumber(i)}: missing level; minRequired ${minRequired}`, {
                level: levelNumber(i),
                minRequired,
                currentlyFound: 0,
                status: 'source_shortfall',
                sourceShortfall: true,
            }));
        }
    }
}

function checkScheme(violations, id, levels) {
    if (!NON_EXEMPT_SET.has(id)) return;
    const expected = id === 'en-dialogues' ? 11 : 10;
    if (levels.length !== expected) {
        violations.push(violation(id, 'scheme', `${id}: expected ${expected} levels + random; got ${levels.length}`));
    }
    const highest = levels.length - 1;
    for (let i = 0; i <= highest; i++) {
        if (num(levels[i] && levels[i].level) !== i + 1) {
            violations.push(violation(id, 'levelNumber', `${id} L${i + 1}: level sequence changed`, { level: i + 1 }));
        }
    }
}

function validateCounts(manifestInput, minimaArg = BPLUS_MINIMA) {
    const violations = [];
    const manifest = getManifest(manifestInput);
    const minima = minimaArg == null ? BPLUS_MINIMA : minimaArg;

    for (const { id, topic } of iterateTopics(manifest)) {
        const levels = arr(topic.levels);
        if (levels.length === 0) {
            violations.push(violation(id, 'empty', `${id}: no per-level entries`));
            continue;
        }

        checkLevelNumbers(violations, id, levels);
        if (!EXEMPT_SET.has(id)) checkScheme(violations, id, levels);

        if (topic.totalLevels != null && num(topic.totalLevels) !== levels.length) {
            violations.push(violation(id, 'totalLevels', `${id}: totalLevels ${topic.totalLevels} != actual ${levels.length}`));
        }
        if (!Number.isInteger(num(topic.totalItems)) || num(topic.totalItems) < 0) {
            violations.push(violation(id, 'totalItems', `${id}: invalid totalItems ${String(topic.totalItems)}`));
        }

        if (!EXEMPT_SET.has(id)) {
            if (ACCUMULATIVE_SET.has(id)) checkAccumulative(violations, id, topic, levels);
            else checkIndependent(violations, id, topic, levels);
        }

        checkMinima(violations, id, levels, minima);
    }

    return result(violations);
}


// ---------------------------------------------------------------------------
// Task 2 — item identity + safe pure transformations + per-level diff report.
// No I/O, no mutation of caller input, no invented content, no shrinking.
// ---------------------------------------------------------------------------

/** @param {*} value */
function cloneValue(value) {
    if (value == null || typeof value !== 'object') return value;
    if (typeof structuredClone === 'function') {
        try { return structuredClone(value); } catch { /* fall back for exotic values */ }
    }
    // Content in this pipeline is JSON. Do not invent or strip fields for JSON-shaped items.
    return JSON.parse(JSON.stringify(value));
}

function normSpace(value) {
    let s = value == null ? '' : String(value);
    if (typeof s.normalize === 'function') s = s.normalize('NFKC');
    return s.trim().replace(/\s+/g, ' ');
}

function normKey(value) {
    return normSpace(value).toLowerCase();
}

function setOwn(obj, key, value) {
    Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true });
    return obj;
}

function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
}

function pick(obj, names, fallback = undefined) {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const name of names) {
        if (hasOwn(obj, name) && obj[name] != null) return obj[name];
    }
    return fallback;
}

function arrayCopy(value) {
    return Array.isArray(value) ? value.slice() : [];
}

function stableStringify(value) {
    if (value == null) return 'null';
    if (typeof value !== 'object') return JSON.stringify(String(value));
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    const keys = Object.keys(value).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** Primary display/identity text for per-level items; never invents content. */
function itemText(item) {
    if (item == null) return '';
    if (typeof item === 'string') return item;
    if (typeof item === 'number' || typeof item === 'boolean') return String(item);
    if (typeof item !== 'object') return '';
    const value =
        item.text ||
        item.title ||
        item.left ||
        item.word ||
        item.name ||
        item.scene ||
        item.id ||
        item.value ||
        '';
    return String(value == null ? '' : value);
}

/** User-facing level name. `anchor` wins; `name`/`levelName`/`label` are fallbacks. */
function levelName(level) {
    if (level == null) return '';
    if (typeof level === 'object') {
        return normSpace(
            level.anchor ||
            level.name ||
            level.levelName ||
            level.label ||
            level.title ||
            level.grade ||
            level.level ||
            ''
        );
    }
    return String(level);
}

function pairKey(left, right) {
    const l = normKey(left);
    const r = normKey(right);
    if (!l && !r) return '';
    if (!r) return l;
    return `${l}|${r}`;
}

/**
 * Symmetric reverse key for `zh-synonyms` / `zh-antonyms` (and `synonyms` / `antonyms`).
 * Accepts an item `{left,right}` or a `left|right` key string. Does not alter content.
 */
function reverseKey(itemOrKey, topicId = 'zh-synonyms') {
    void topicId;
    if (itemOrKey == null) return '';
    if (typeof itemOrKey === 'string') {
        const raw = itemOrKey;
        if (!raw.includes('|')) return normKey(raw);
        const [left, ...rest] = raw.split('|');
        const right = rest.join('|');
        return `${normKey(right)}|${normKey(left)}`;
    }
    if (typeof itemOrKey !== 'object') return normKey(itemOrKey);
    return pairKey(itemOrKey.right, itemOrKey.left);
}

/** Stable poem identity. Title + author identity; lines/content changes are value changes, not silent key loss. */
function poemKey(item) {
    if (item == null) return '';
    if (typeof item === 'string') return normKey(item);
    if (typeof item !== 'object') return normKey(item);
    const title = normKey(item.title || item.text || item.name || '');
    const author = normKey(item.author || item.poet || item.poetName || '');
    if (!title && !author) return normKey(itemText(item));
    if (!author) return title;
    return `${title}|${author}`;
}

/** Stable dialogue identity. Real `id` wins; otherwise scene + ordered turns content. */
function dialogueKey(item) {
    if (item == null) return '';
    if (typeof item === 'string') return normKey(item);
    if (typeof item !== 'object') return normKey(item);
    const id = normKey(item.id || item.dialogueId || item.key || '');
    if (id) return id;
    const scene = normKey(item.scene || item.text || item.title || '');
    const turns = arrayCopy(item.turns).map(turn => {
        if (turn == null) return '';
        if (typeof turn === 'string') return normKey(turn);
        return stableStringify({
            speaker: normKey(turn.speaker || ''),
            text: normKey(turn.text || ''),
            zh: normKey(turn.zh || ''),
        });
    });
    const body = turns.join(' '); // keep output aligned with `normKey`: literal `\n` / whitespace → matching spaces
    if (!scene && !body) return normKey(itemText(item));
    if (!body) return scene;
    return `${scene}|${body}`;
}

const TOPIC_TYPE = Object.freeze({
    // Chinese
    'zh-chars': 'zh-chars',
    'zh-char': 'zh-chars',
    'zh-word': 'zh-words',
    'zh-words': 'zh-words',
    'zh-antonyms': 'zh-antonyms',
    'zh-antonym': 'zh-antonyms',
    'zh-synonyms': 'zh-synonyms',
    'zh-synonym': 'zh-synonyms',
    'zh-idioms': 'zh-idioms',
    'zh-idiom': 'zh-idioms',
    'zh-phrases': 'zh-phrases',
    'zh-phrase': 'zh-phrases',
    'zh-poems': 'zh-poems',
    'zh-poem': 'zh-poems',
    'zh-word-pairs': 'zh-word-pairs',
    'zh-word-pair': 'zh-word-pairs',
    // English
    'en-words': 'en-words',
    'en-word': 'en-words',
    'en-sentences': 'en-sentences',
    'en-sentence': 'en-sentences',
    'en-word-pairs': 'en-word-pairs',
    'en-word-pair': 'en-word-pairs',
    'en-dialogues': 'en-dialogues',
    'en-dialogue': 'en-dialogues',
    'en-common': 'en-common',
    // Unprefixed aliases (inside per-level data / per-topic callers)
    'chars': 'zh-chars',
    'char': 'zh-chars',
    'words': 'zh-words',
    'word': 'zh-words',
    'idioms': 'zh-idioms',
    'idiom': 'zh-idioms',
    'antonyms': 'zh-antonyms',
    'antonym': 'zh-antonyms',
    'synonyms': 'zh-synonyms',
    'synonym': 'zh-synonyms',
    'phrases': 'zh-phrases',
    'phrase': 'zh-phrases',
    'poems': 'zh-poems',
    'poem': 'zh-poems',
    'sentences': 'en-sentences',
    'sentence': 'en-sentences',
    'dialogues': 'en-dialogues',
    'dialogue': 'en-dialogues',
    'common': 'en-common',
    'word-pairs': 'zh-word-pairs',
    'word-pair': 'zh-word-pairs',
});

function inferTopicId(item) {
    if (!item || typeof item !== 'object') return '';
    if (Array.isArray(item.turns) || (item.scene && item.id)) return 'en-dialogues';
    if (Array.isArray(item.lines) || (item.title && item.author)) return 'zh-poems';
    if (item.left != null && item.right != null) return item.parts || item.partPinyins ? 'zh-word-pairs' : 'zh-synonyms';
    if (item.pinyin && item.meaning && normSpace(item.text).length === 1) return 'zh-chars';
    if (item.pinyin && item.meaning) return 'zh-words';
    if (item.zh && item.text) return 'en-words';
    return '';
}

function canonicalTopicId(topicId, item = {}) {
    const raw = normSpace(topicId || '').toLowerCase().replace(/_/g, '-');
    if (!raw) return inferTopicId(item) || '';
    if (hasOwn(TOPIC_TYPE, raw)) return TOPIC_TYPE[raw];
    // Per-level data sometimes passes `zh` + unprefixed type; prefer shape sniffing over inventing a type.
    if (raw === 'word-pairs') return inferTopicId(item) === 'en-word-pairs' ? 'en-word-pairs' : 'zh-word-pairs';
    if (raw === 'words') return inferTopicId(item) === 'en-words' ? 'en-words' : 'zh-words';
    return raw;
}

/**
 * Stable item key normalized per type.
 * `topicId` accepts `zh-*`, `en-*`, or unprefixed per-level aliases.
 */
function itemKey(topicId, item) {
    if (item == null) return '';
    if (typeof item === 'string') return normKey(item);
    if (typeof item !== 'object') return normKey(item);

    const type = canonicalTopicId(topicId, item);
    switch (type) {
        case 'zh-synonyms':
        case 'zh-antonyms':
        case 'synonyms':
        case 'antonyms':
            return pairKey(item.left, item.right);
        case 'zh-poems':
        case 'poems':
            return poemKey(item);
        case 'en-dialogues':
        case 'dialogues':
            return dialogueKey(item);
        case 'zh-word-pairs':
        case 'en-word-pairs':
        case 'word-pairs': {
            const textKey = normKey(item.text || item.word || '');
            if (textKey) return textKey;
            const parts = [item.left, item.mid, item.right].filter(v => v != null && v !== '').map(normKey).join('');
            if (parts) return parts;
            return pairKey(item.left, item.right);
        }
        case 'zh-chars':
        case 'zh-words':
        case 'zh-idioms':
        case 'zh-phrases':
        case 'en-words':
        case 'en-sentences':
        case 'en-common':
        default:
            return normKey(itemText(item) || item.id || item.title || item.scene || '');
    }
}

const KEY_MATCH_TOPICS = Object.freeze([
    '',
    ...Object.keys(TOPIC_TYPE),
    'zh-chars', 'zh-words', 'zh-antonyms', 'zh-synonyms', 'zh-idioms', 'zh-phrases', 'zh-poems', 'zh-word-pairs',
    'en-words', 'en-sentences', 'en-word-pairs', 'en-dialogues', 'en-common',
]);

function matchingKeys(item) {
    const keys = new Set();
    if (item == null) return keys;
    if (typeof item === 'string') { keys.add(item); keys.add(normKey(item)); return keys; }
    const rawText = itemText(item);
    if (rawText) { keys.add(rawText); keys.add(normKey(rawText)); }
    if (item.id) { keys.add(String(item.id)); keys.add(normKey(item.id)); }
    if (item.title) { keys.add(String(item.title)); keys.add(normKey(item.title)); }
    if (item.scene) { keys.add(String(item.scene)); keys.add(normKey(item.scene)); }
    if (item.left != null && item.right != null) {
        keys.add(`${item.left}|${item.right}`);
        keys.add(pairKey(item.left, item.right)); // reverseKey is for duplicate scans; matching uses stable itemKey
    }
    for (const topic of KEY_MATCH_TOPICS) {
        const k = itemKey(topic, item);
        if (k) keys.add(k);
    }
    return keys;
}

function matchingKeysNormalized(item) {
    const out = new Set();
    for (const k of matchingKeys(item)) out.add(String(k));
    for (const k of matchingKeys(item)) out.add(normKey(k));
    return out;
}

function findMatchIndex(items, match) {
    const source = Array.isArray(items) ? items : [];
    if (match == null) return -1;
    if (typeof match === 'number') return Number.isInteger(match) && match >= 0 && match < source.length ? match : -1;
    if (typeof match === 'function') return source.findIndex((item, index, arr) => Boolean(match(item, index, arr)));
    if (typeof match === 'object') {
        const direct = source.findIndex(item => item === match || isDeepStrictEqual(item, match));
        if (direct !== -1) return direct;
        const nestedKey = match.key || match.originalKey || match.itemKey || match.from || match.original || match.old;
        if (nestedKey != null) return findMatchIndex(source, nestedKey);
        const matchKeys = matchingKeysNormalized(match);
        return source.findIndex(item => intersects(matchingKeysNormalized(item), matchKeys));
    }

    const raw = String(match);
    const normalized = normKey(raw);
    return source.findIndex(item => {
        const keys = matchingKeysNormalized(item);
        return keys.has(raw) || keys.has(normalized);
    });
}

function intersects(a, b) {
    for (const value of a) if (b.has(value)) return true;
    return false;
}

/** Returns the matching item itself unchanged; does not mutate or clone any field. */
function moveItem(item, ...rest) {
    if (Array.isArray(item)) {
        // Convenience array dispatch; canonical item-level contract is reference passthrough.
        const [match, steps, direction = 'up'] = rest;
        return direction === 'down' ? applyMoveDown(item, match, steps) : applyMoveUp(item, match, steps);
    }
    return item;
}

function annotateArray(array, props) {
    for (const [key, value] of Object.entries(props)) {
        Object.defineProperty(array, key, { value, enumerable: false, configurable: true });
    }
    return array;
}

/** `applyMoveUp(items, key|index|predicate, steps=1)`; returns a copy; count + item values unchanged. */
function applyMoveUp(items, match, steps = 1) {
    const source = Array.isArray(items) ? items : [];
    const originalCopy = source.slice();
    const i = findMatchIndex(source, match);
    const stepsValid = steps === undefined || (Number.isInteger(steps) && steps > 0);
    const shift = stepsValid ? (steps === undefined ? 1 : steps) : 0;

    if (i === -1) return annotateArray(originalCopy, { ok: false, status: 'unverified_keep', reason: 'no matching item; nothing changed' });
    if (!stepsValid) return annotateArray(originalCopy, { ok: false, status: 'unverified_keep', reason: 'invalid steps; must be a positive integer', unchanged: true });

    // matching + invalid `steps=0`, negative, non-integer can't silently report a move.
    if (i === 0) return annotateArray(originalCopy, { ok: true, status: 'no-op', reason: 'matching item already at top; nothing moved', unchanged: true });
    const target = Math.max(0, i - shift);
    if (target === i) return annotateArray(originalCopy, { ok: true, status: 'no-op', reason: 'nothing moved', unchanged: true });
    const item = source[i];
    const out = [
        ...source.slice(0, target),
        item,
        ...source.slice(target, i),
        ...source.slice(i + 1),
    ];
    return annotateArray(out, { ok: true, status: 'move-up', key: match, from: i, to: target });
}

/** `applyMoveDown(items, key|index|predicate, steps=1)`; returns a copy; count + item values unchanged. */
function applyMoveDown(items, match, steps = 1) {
    const source = Array.isArray(items) ? items : [];
    const originalCopy = source.slice();
    const i = findMatchIndex(source, match);
    const last = source.length - 1;
    const stepsValid = steps === undefined || (Number.isInteger(steps) && steps > 0);
    const shift = stepsValid ? (steps === undefined ? 1 : steps) : 0;

    if (i === -1) return annotateArray(originalCopy, { ok: false, status: 'unverified_keep', reason: 'no matching item; nothing changed' });
    if (!stepsValid) return annotateArray(originalCopy, { ok: false, status: 'unverified_keep', reason: 'invalid steps; must be a positive integer', unchanged: true });

    if (i === last) return annotateArray(originalCopy, { ok: true, status: 'no-op', reason: 'matching item already at bottom; nothing moved', unchanged: true });
    const target = Math.min(last, i + shift);
    if (target === i) return annotateArray(originalCopy, { ok: true, status: 'no-op', reason: 'nothing moved', unchanged: true });
    const item = source[i];
    const out = [
        ...source.slice(0, i),
        ...source.slice(i + 1, target + 1),
        item,
        ...source.slice(target + 1),
    ];
    return annotateArray(out, { ok: true, status: 'move-down', key: match, from: i, to: target });
}

function replacementCheckFailures(checks) {
    if (checks === true) return [];
    return ['replacementChecked must be strictly === true; object checks / truthy values are not accepted'];
}

function replacementCheckedPass(checks) { return checks === true; }

/**
 * `replaceItem(old,new,replacementChecked,topicId?)`.
 * `replacementChecked` must be strictly `true`; object checks / truthy values are blocked.
 * Checked returns `to === new`; blocked returns `to === old`, `status='unverified_keep'`, `map=null`.
 * No caller object is mutated; any new fields in replacement are preserved only when checked.
 */
function replaceItem(oldItem, newItem, replacementChecked, topicId = '') {
    const checked = replacementCheckedPass(replacementChecked);
    const checksObj = replacementChecked && typeof replacementChecked === 'object' && !Array.isArray(replacementChecked) ? replacementChecked : {};
    const tid = topicId || checksObj.topicId || checksObj.topic || inferTopicId(oldItem) || '';
    const fromKey = itemKey(tid, oldItem);
    const proposedKey = itemKey(tid, newItem);
    const toKey = checked ? proposedKey : fromKey;

    if (!checked) {
        return {
            ok: false,
            status: 'unverified_keep',
            from: oldItem,
            to: oldItem,
            proposed: oldItem,
            proposedReplacement: newItem, // explicitly separate from actual `to`; nothing silently changed
            original: oldItem,
            replacement: null,
            fromKey,
            toKey: fromKey,
            originalKey: fromKey,
            proposedKey,
            key: fromKey,
            map: null,
            originalToProposed: null,
            'original→proposed': null,
            reasons: replacementCheckFailures(replacementChecked),
        };
    }

    const map = setOwn({}, fromKey, proposedKey);
    return {
        ok: true,
        status: 'replace',
        from: oldItem,
        to: newItem, // `to === new`
        proposed: newItem,
        proposedReplacement: newItem,
        original: oldItem,
        replacement: newItem,
        fromKey,
        toKey,
        originalKey: fromKey,
        proposedKey,
        key: fromKey,
        map,
        originalToProposed: { ...map },
        'original→proposed': { ...map },
        reasons: [],
    };
}

/** `applyReplace(items, match, replacement, replacementChecked, topicId?)`; returns a new array. */
function applyReplace(items, match, replacement, replacementChecked, topicId = '') {
    const source = Array.isArray(items) ? items : [];
    const originalCopy = source.slice();
    const i = findMatchIndex(source, match);
    if (i === -1) {
        return annotateArray(originalCopy, {
            ok: false,
            status: 'unverified_keep',
            items: originalCopy,
            report: { ok: false, status: 'unverified_keep', reasons: ['no matching item; nothing changed'] },
            originalToProposed: null,
            'original→proposed': null,
            unverifiedKeep: [{ key: match, status: 'unverified_keep', reasons: ['no matching item; nothing changed'] }],
            unverified_keep: [{ key: match, status: 'unverified_keep', reasons: ['no matching item; nothing changed'] }],
        });
    }

    const original = source[i];
    const checksObj = replacementChecked && typeof replacementChecked === 'object' && !Array.isArray(replacementChecked) ? replacementChecked : {};
    const tid = topicId || checksObj.topicId || checksObj.topic || inferTopicId(original) || '';
    const replaceResult = replaceItem(original, replacement, replacementChecked, tid);

    if (!replaceResult.ok) {
        const unverified = [{ key: replaceResult.fromKey, status: 'unverified_keep', reasons: replaceResult.reasons }];
        return annotateArray(originalCopy, {
            ok: false,
            status: 'unverified_keep', // reports unverified_keep; original remains in place
            items: originalCopy,
            report: replaceResult,
            replaceItem: replaceResult,
            originalToProposed: null,
            'original→proposed': null,
            unverifiedKeep: unverified,
            unverified_keep: unverified,
        });
    }

    const out = source.slice();
    out[i] = replacement; // only checked replacements are swapped; `replaceItem.to===new`
    return annotateArray(out, {
        ok: true,
        status: 'replace',
        items: out,
        report: replaceResult,
        replaceItem: replaceResult,
        originalToProposed: replaceResult.map,
        'original→proposed': replaceResult.map,
        replaced: [{ from: replaceResult.fromKey, to: replaceResult.toKey }],
    });
}

const ADD_VERIFIED_REQUIRED_CHECKS = Object.freeze([
    'sourceVerified',
    'licenseVerified',
    'accuracyVerified',
    'noDuplicate',
    'noShrink',
    'gradeVerified',
]);

const ADD_VERIFIED_ALLOWED_EXTRA_CHECKS = Object.freeze([
    'source', 'sourceVersion', 'sourceUrl', 'license', 'provenance', 'attribution', 'changes', 'conditions',
    'accuracyChecked', 'renderingChecked', 'simplicityChecked', 'reusePermission', 'xinhuaVerified',
]);

/**
 * `addVerified(item, checks)`. Exactly six checks gate; all must be `=== true`.
 * Extra source/license/provenance fields are carried by callers but do not replace these gates.
 */
function addVerified(item, checks = {}) {
    const checksObj = checks && typeof checks === 'object' && !Array.isArray(checks) ? checks : {};
    const reasons = [];
    for (const name of ADD_VERIFIED_REQUIRED_CHECKS) {
        if (checksObj[name] !== true) reasons.push(`${name} must be === true`);
    }

    if (reasons.length > 0) {
        return {
            ok: false,
            status: 'source_shortfall', // `unverified_keep` applies to existing items, not new additions
            item: null,
            proposed: item, // caller-provided proposed item; not added
            proposedItem: item,
            reasons,
            missingChecks: reasons.map(r => r.replace(/ must be === true$/, '')),
        };
    }

    return {
        ok: true,
        status: 'added',
        item: cloneValue(item), // checked output is cloned; caller input not mutated
        proposed: item,
        proposedItem: item,
        reasons: [],
        missingChecks: [],
    };
}

function normalizeKeyList(list, topicId = '') {
    if (!list) return [];
    const values = list instanceof Set ? [...list] : Array.isArray(list) ? list : [list];
    return values.map(value => {
        if (value == null) return '';
        if (typeof value === 'string') return normKey(value); // keys are normalized; raw identity matching is separate
        return itemKey(topicId, value);
    }).filter(Boolean);
}

/** `applyAdd(items,item,checks,noDuplicateKeys?,topicId?)`; failed returns original copy + `source_shortfall`. */
function applyAdd(items, item, checks = {}, noDuplicateKeys = null, topicId = '') {
    const source = Array.isArray(items) ? items : [];
    const originalCopy = source.slice();
    const checksObj = checks && typeof checks === 'object' && !Array.isArray(checks) ? checks : {};
    const tid = topicId || checksObj.topicId || checksObj.topic || inferTopicId(item) || '';
    const verified = addVerified(item, checks);

    if (!verified.ok) {
        return { ok: false, status: 'source_shortfall', items: originalCopy, added: null, reasons: verified.reasons };
    }

    // `checks.noDuplicate===true` is caller proof; if explicit keys are supplied, verify them + current keys.
    const itemK = itemKey(tid, item);
    const reasons = [];
    if (noDuplicateKeys != null) {
        const known = new Set([
            ...source.map(existing => itemKey(tid, existing)),
            ...normalizeKeyList(noDuplicateKeys, tid),
        ]);
        if (itemK && known.has(itemK)) reasons.push(`duplicate key ${itemK}`);
    }

    if (reasons.length > 0) {
        return { ok: false, status: 'source_shortfall', items: originalCopy, added: null, reasons };
    }

    const clonedItem = cloneValue(item); // checked additions are cloned; no caller input mutation
    return {
        ok: true,
        status: 'added',
        items: [...source, clonedItem], // pure copy; original items + fields retained
        added: clonedItem,
        reasons: [],
    };
}

const REMOVE_NET_REASONS = Object.freeze(['invalid', 'duplicate', 'clearly_unsuitable']);
const REMOVE_NET_REQUIRED_CHECKS = Object.freeze(['proven', 'replacementOrSourceChecked', 'noShrink']);

/** `removeNet(item, checks)`. Checked `remove-net`; blocked `unverified_keep`; never silently removes. */
function removeNet(item, checks = {}) {
    const checksObj = checks && typeof checks === 'object' ? checks : {};
    const reasons = [];

    if (!REMOVE_NET_REASONS.includes(checksObj.reason)) {
        reasons.push(`reason must be one of ${REMOVE_NET_REASONS.join(', ')}`);
    }
    for (const name of REMOVE_NET_REQUIRED_CHECKS) {
        if (checksObj[name] !== true) reasons.push(`${name} must be === true`);
    }

    if (reasons.length > 0) {
        return { ok: false, status: 'unverified_keep', item, removed: null, reasons };
    }

    return { ok: true, status: 'remove-net', removed: item, item, reason: checksObj.reason, reasons: [] };
}

function compensationProofPass(compensationProof) {
    if (compensationProof === true) return true;
    return Boolean(
        compensationProof &&
        typeof compensationProof === 'object' &&
        compensationProof.noShrink === true &&
        compensationProof.replacementOrSourceChecked === true
    );
}

/**
 * `applyRemoveNet(items, match, checks, compensationProof?)`.
 *
 * Canonical pure form returns `{ ok,status,items,removed }`.
 * Removes only a matching item when `removeNet(item,checks).ok===true`.
 * `checks` must include `reason`, `proven`, `replacementOrSourceChecked`, `noShrink` (all proofs `===true`).
 * `checks.noShrink` is caller proof; this helper does not infer no-shrink.
 * When optional `compensationProof` is supplied, it must prove `true`, or
 * `{ noShrink:true, replacementOrSourceChecked:true }`. Failed checks return original copy + `unverified_keep`.
 * Caller should separately check final no-shrink with `validateNoShrink`; this helper does not infer it.
 * A direct removal can shrink an intermediate array; caller must prove final compensation/source + no-shrink.
 */
function applyRemoveNet(items, match, checks = {}, compensationProof) {
    const source = Array.isArray(items) ? items : [];
    const originalCopy = source.slice();
    const checksObj = checks && typeof checks === 'object' ? checks : {};
    const i = findMatchIndex(source, match);

    if (i === -1) return { ok: false, status: 'unverified_keep', items: originalCopy, removed: null, reasons: ['no matching item; nothing removed'] };

    const item = source[i];
    const evaluated = removeNet(item, checksObj);
    const compensationOk = compensationProof === undefined ? true : compensationProofPass(compensationProof);

    if (!evaluated.ok || !compensationOk) {
        const reasons = [...(evaluated.reasons || [])];
        if (!compensationOk) reasons.push('compensationProof must prove noShrink + replacementOrSourceChecked (or === true)');
        return { ok: false, status: 'unverified_keep', items: originalCopy, removed: null, reasons };
    }

    return {
        ok: true,
        status: 'remove-net', // hyphenated status matching `remove-net`; `removedNet` report alias uses camelCase field
        items: [...source.slice(0, i), ...source.slice(i + 1)],
        removed: item,
        reason: checksObj.reason,
        reasons: [],
    };
}

// --- Diff report --------------------------------------------------------------

function sourceLicenseList(options) {
    return normalizeList(pick(options, ['sourceLicenseFindings', 'source-license', 'source_license', 'sourceLicense', 'sourceLicenseViolations'], []));
}

function normalizeList(value) {
    if (value == null || value === false) return [];
    if (value === true) return [{ reason: 'reported' }];
    if (Array.isArray(value)) return value.map(cloneValue);
    return [cloneValue(value)];
}

function shortfallReasonOf(entry) {
    if (typeof entry === 'string') return entry;
    if (entry && typeof entry === 'object') return entry.reason || entry.finding || entry.message || entry.sourceShortfallReason || '';
    return '';
}

function extractItemsSide(input, side, options = {}) {
    // Direct per-level arrays + `{items}` wrappers + `{original,proposed}` wrappers + keyed aliases.
    let value = input;
    const optionNames = side === 'original'
        ? ['originalItems', 'original', 'oldItems', 'originalContent', 'oldSlice']
        : ['proposedItems', 'proposed', 'newItems', 'proposedContent', 'newSlice'];

    for (const name of optionNames) {
        if (hasOwn(options, name) && options[name] != null) { value = options[name]; break; }
    }

    // If a single `{original,proposed}` wrapper was passed, extract matching side.
    if (side === 'original' && value && typeof value === 'object' && !Array.isArray(value) && !Array.isArray(value.items)) {
        if (Array.isArray(value.originalItems)) value = value.originalItems;
        else if (Array.isArray(value.original)) value = value.original;
        else if (Array.isArray(value.oldItems)) value = value.oldItems;
    }
    if (side === 'proposed' && value && typeof value === 'object' && !Array.isArray(value) && !Array.isArray(value.items)) {
        if (Array.isArray(value.proposedItems)) value = value.proposedItems;
        else if (Array.isArray(value.proposed)) value = value.proposed;
        else if (Array.isArray(value.newItems)) value = value.newItems;
    }

    if (Array.isArray(value)) return value.slice();
    if (!value || typeof value !== 'object') return [];
    if (Array.isArray(value.items)) return value.items.slice();
    if (side === 'original') {
        if (Array.isArray(value.originalItems)) return value.originalItems.slice();
        if (Array.isArray(value.original)) return value.original.slice();
        if (Array.isArray(value.oldItems)) return value.oldItems.slice();
    } else {
        if (Array.isArray(value.proposedItems)) return value.proposedItems.slice();
        if (Array.isArray(value.proposed)) return value.proposed.slice();
        if (Array.isArray(value.newItems)) return value.newItems.slice();
    }
    return [];
}

function mappingKey(value, topicId) {
    if (value == null) return null;
    if (typeof value === 'string') return normKey(value);
    if (typeof value === 'object') return itemKey(topicId, value);
    return normKey(value);
}

function mergeSuppliedMapping(map, source, topicId, reasons = null) {
    if (!source) return;
    if (Array.isArray(source)) {
        for (const entry of source) mergeSuppliedMapping(map, entry, topicId, reasons);
        return;
    }
    if (typeof source !== 'object') return;

    // `replaceItem` output + generic replacement records.
    if (source.map) mergeSuppliedMapping(map, source.map, topicId, reasons);
    if (source.originalToProposed) mergeSuppliedMapping(map, source.originalToProposed, topicId, reasons);
    if (source['original→proposed']) mergeSuppliedMapping(map, source['original→proposed'], topicId, reasons);

    // Array form `[from,to]`.
    if (source.length === 2 && typeof source[0] !== 'undefined') {
        const from = mappingKey(source[0], topicId);
        const to = source[1] == null ? null : mappingKey(source[1], topicId);
        if (from) setOwn(map, from, to);
        return;
    }

    const hasExplicitFrom =
        hasOwn(source, 'from') || hasOwn(source, 'originalKey') || hasOwn(source, 'key') || hasOwn(source, 'original') ||
        hasOwn(source, 'old') || hasOwn(source, 'fromKey') || hasOwn(source, 'originalItem') || hasOwn(source, 'oldItem');
    const hasExplicitTo =
        hasOwn(source, 'to') || hasOwn(source, 'proposedKey') || hasOwn(source, 'newKey') || hasOwn(source, 'proposed') ||
        hasOwn(source, 'replacement') || hasOwn(source, 'new') || hasOwn(source, 'toKey') || hasOwn(source, 'proposedItem') ||
        hasOwn(source, 'newItem');

    if (hasExplicitFrom && (hasExplicitTo || hasOwn(source, 'removed') || source.status === 'remove-net')) {
        const from = mappingKey(
            source.fromKey ?? source.originalKey ?? source.key ?? source.from ?? source.original ?? source.old ?? source.originalItem ?? source.oldItem,
            topicId
        );
        const toRaw =
            source.toKey ?? source.proposedKey ?? source.newKey ?? source.to ?? source.proposed ?? source.replacement ?? source.new ?? source.proposedItem ?? source.newItem;
        const to = source.status === 'remove-net' && !hasExplicitTo ? null : toRaw == null ? null : mappingKey(toRaw, topicId);
        if (from) setOwn(map, from, to);
        if (reasons) {
            const suppliedReason =
                source.reason ||
                (Array.isArray(source.reasons) && source.reasons.length > 0 ? source.reasons : null);
            if (suppliedReason) setOwn(reasons, from, suppliedReason);
        }
        return;
    }

    // Plain object map `{ originalKey: proposedKey|null, ... }`.
    // Avoid re-processing nested metadata containers.
    for (const [key, value] of Object.entries(source)) {
        if (['map', 'originalToProposed', 'original→proposed', 'reasons', 'reason'].includes(key)) continue;
        if (value == null || typeof value === 'string') {
            const from = mappingKey(key, topicId);
            const to = value == null ? null : mappingKey(value, topicId);
            if (from) setOwn(map, from, to);
        }
    }
}

function extractSuppliedOriginalToProposed(options, topicId) {
    const map = {};
    const reasons = {};
    const sources = [
        options.originalToProposed,
        options['original→proposed'],
        options.original_to_proposed,
        options.originalMap,
        options.replacementMap,
        options.replacements,
        options.replacement,
        options.replace,
        options.replaced,
        options.map,
    ];
    for (const source of sources) mergeSuppliedMapping(map, source, topicId, reasons);
    return { map, reasons };
}

function diffLevelNumber(options = {}) {
    let value = 1;
    if (options.levelNumber != null) value = options.levelNumber;
    else if (options.level != null) {
        if (typeof options.level === 'object') value = options.level.level || options.level.levelNumber || options.level.number || 1;
        else value = options.level;
    } else if (options.levelName != null && int(options.levelName)) value = int(options.levelName);
    const n = int(value);
    return Number.isInteger(n) && n > 0 ? n : 1;
}

function resolveMinRequired(options, topicId, level, oldCount) {
    let value = null;
    if (hasOwn(options, 'minRequired') && options.minRequired != null) value = options.minRequired;
    else if (hasOwn(options, 'minimum') && options.minimum != null) value = options.minimum;
    else if (hasOwn(options, 'minRequiredPerLevel') && options.minRequiredPerLevel != null) value = options.minRequiredPerLevel;
    else if (BPLUS_MINIMA[topicId]) value = BPLUS_MINIMA[topicId][level - 1];
    else return oldCount;

    if (Array.isArray(value)) value = value[level - 1];
    if (value && typeof value === 'object') {
        if (hasOwn(value, topicId)) value = value[topicId][level - 1];
        else if (value[level - 1] != null) value = value[level - 1];
    }
    const n = num(value);
    return Number.isFinite(n) && n >= 0 ? n : oldCount;
}

function numOrNull(value) {
    if (value == null || value === '') return null;
    const n = num(value);
    return Number.isFinite(n) ? n : null;
}

function findUnconsumedProposedIndex(proposedIndicesByKey, key, proposedConsumed) {
    if (!key) return -1;
    const occurrences = hasOwn(proposedIndicesByKey, key) ? proposedIndicesByKey[key] : [];
    for (const index of occurrences) {
        if (!proposedConsumed.has(index)) return index;
    }
    return -1;
}

function hasProposedKey(proposedIndicesByKey, key) {
    if (!key) return false;
    return hasOwn(proposedIndicesByKey, key) && proposedIndicesByKey[key].length > 0;
}

function makeDiffReport(topicId, originalInput, proposedInput, options = {}) {
    const id = String(topicId || options.topicId || options.topic || '').trim();
    const opts = options && typeof options === 'object' ? options : {};

    // Per-level `{original,proposed}` wrapper convenience.
    let originalSource = originalInput;
    let proposedSource = proposedInput;
    if (proposedSource == null && originalSource && typeof originalSource === 'object' && !Array.isArray(originalSource)) {
        if (originalSource.original != null || originalSource.originalItems != null || originalSource.oldItems != null) {
            proposedSource = originalSource.proposed ?? originalSource.proposedItems ?? originalSource.newItems ?? [];
            originalSource = originalSource.original ?? originalSource.originalItems ?? originalSource.oldItems ?? [];
        }
    }

    const originalItems = extractItemsSide(originalSource, 'original', opts);
    const proposedItems = extractItemsSide(proposedSource, 'proposed', opts);

    // Canonicalize alias topic ids before per-topic matching + B+ lookup. Output `topic` keeps caller id;
    // `minRequired`, `BPLUS_MINIMA`, `original→proposed`, etc. use `canonicalTopicId`, never an alias that lowers targets.
    const canonicalId = canonicalTopicId(id, originalItems[0] || proposedItems[0] || {});
    const oldItems = originalItems.slice();
    const newItems = proposedItems.slice();
    const originalSnapshot = cloneValue(originalItems);
    const proposedSnapshot = cloneValue(proposedItems);

    const level = diffLevelNumber(opts);
    const oldCount = originalItems.length;
    const newCount = proposedItems.length;
    const minRequired = resolveMinRequired(opts, canonicalId, level, oldCount);

    const originalKeys = originalItems.map(item => itemKey(canonicalId, item));
    const proposedKeys = proposedItems.map(item => itemKey(canonicalId, item));

    const proposedIndicesByKey = {};
    for (let i = 0; i < proposedItems.length; i++) {
        const key = proposedKeys[i];
        if (!key) continue;
        if (!hasOwn(proposedIndicesByKey, key)) setOwn(proposedIndicesByKey, key, []);
        proposedIndicesByKey[key].push(i); // preserve every duplicate occurrence; matching is per original/proposed occurrence
    }

    const supplied = extractSuppliedOriginalToProposed(opts, canonicalId);
    const originalToProposed = {};
    const replacementReasons = { ...supplied.reasons };
    const suppliedMap = supplied.map; // caller-supplied original→proposed; merged per original + supplied moves below; no invention

    const kept = [];
    const replaced = [];
    const removedNet = [];
    const removedDetails = [];
    const proposedConsumed = new Set(); // proposed *occurrence indices*, not keys; duplicate keys can match 1:1
    const factualFindings = normalizeList(pick(opts, ['factualFindings', 'factual', 'factual_findings', 'factualReview'], []));
    const sourceLicenseFindings = sourceLicenseList(opts);
    const unverifiedKeep = normalizeList(pick(opts, ['unverifiedKeep', 'unverified_keep', 'unverified', 'unverified_keeps'], []));
    let sourceShortfall = normalizeList(pick(opts, ['sourceShortfall', 'source_shortfall', 'source-shortfall'], []));

    const replacedKeys = [];
    const addedKeys = [];
    const addedItems = [];

    // Caller-supplied `removed` aliases (`removed`, `removedNet`, `remove-net`, `removeNet`, `removedKeys`).
    // These only label original keys; actual matching + no-shrink still decides what is conservatively emitted.
    const suppliedRemoved = normalizeKeyList(pick(opts, ['removed', 'removedNet', 'remove-net', 'removeNet', 'removedKeys'], []), canonicalId);
    const suppliedRemovedSet = new Set(suppliedRemoved);

    for (let i = 0; i < originalItems.length; i++) {
        const original = originalItems[i];
        const originalKey = originalKeys[i];
        let targetKey = null; // proposed stable key
        let targetProposedIndex = -1; // proposed occurrence, for duplicate-key matching

        if (originalKey && suppliedRemovedSet.has(originalKey) && !hasProposedKey(proposedIndicesByKey, originalKey)) {
            targetKey = null; // explicit removal; generated unmatched removal would already cover it
        } else if (originalKey) {
            const hasSupplied = hasOwn(suppliedMap, originalKey);
            const suppliedTarget = hasSupplied ? suppliedMap[originalKey] : undefined;

            if (hasSupplied && suppliedTarget === null) {
                targetKey = null;
            } else {
                let candidateIndex = -1;

                // Checked/proposed replacement map can name a different proposed key + occurrence.
                if (hasSupplied && suppliedTarget) {
                    candidateIndex = findUnconsumedProposedIndex(proposedIndicesByKey, suppliedTarget, proposedConsumed);
                    if (candidateIndex !== -1) targetKey = suppliedTarget;
                }

                // Conservative matching-key matching; can supplement checked replacement map only when actual proposed key exists.
                if (candidateIndex === -1) {
                    const matchingIndex = findUnconsumedProposedIndex(proposedIndicesByKey, originalKey, proposedConsumed);
                    if (matchingIndex !== -1) { // if `hasSupplied`, fall back only to actual matching key; can't invent `suppliedTarget`
                        candidateIndex = matchingIndex;
                        targetKey = originalKey;
                    }
                }

                targetProposedIndex = candidateIndex;
            }
        }

        if (targetProposedIndex === -1) {
            removedNet.push(originalKey); // `remove-net`, not silently shrunk; verified replacement/source + no-shrink not inferred
            removedDetails.push({
                key: originalKey,
                item: cloneValue(original),
                reason: 'unmatched original occurrence; verified invalid/duplicate/clearly_unsuitable + replacement/source + no-shrink not inferred',
                replacementOrSourceCheck: false,
            });
            if (originalKey) {
                if (!hasOwn(originalToProposed, originalKey)) setOwn(originalToProposed, originalKey, null); // original removed→null
                // Never overwrite an earlier `originalKey→proposedKey` outcome for a different duplicate occurrence with `null`.
            }
            continue;
        }

        proposedConsumed.add(targetProposedIndex);
        if (originalKey) setOwn(originalToProposed, originalKey, targetKey); // matching keep/replace + supplied moved maps; duplicates match 1:1

        const proposed = proposedItems[targetProposedIndex];
        if (originalKey === targetKey && isDeepStrictEqual(original, proposed)) {
            kept.push(originalKey); // duplicate keys can appear once per matched duplicate occurrence
        } else {
            const from = originalKey;
            const to = targetKey;
            replaced.push({
                from, to,
                originalKey: from,
                proposedKey: to,
                key: from,
                original: cloneValue(original),
                proposed: cloneValue(proposed),
                old: cloneValue(original),
                new: cloneValue(proposed),
                reason: replacementReasons[from] || pick(opts, ['replacementReason'], 'checked replacement or inferred matching-key-value-change'),
            });
            replacedKeys.push(from);
            if (targetKey !== originalKey || !isDeepStrictEqual(original, proposed)) {
                if (pick(opts, ['factualChecked', 'factualVerified', 'replacementChecked'], false) !== true) {
                    factualFindings.push({
                        type: 'factual',
                        key: from,
                        finding: targetKey === originalKey
                            ? 'matching key + changed value; verified factual checks not inferred'
                            : 'checked/proposed replacement; verified factual checks not inferred',
                        originalKey: from,
                        proposedKey: to,
                    });
                }
            }
        }
    }

    // Preserve explicitly supplied original→proposed entries for moves/removals not matched above, never invent proposed keys.
    for (const [key, value] of Object.entries(suppliedMap)) {
        if (!hasOwn(originalToProposed, key)) setOwn(originalToProposed, key, value);
        // Mark proposed target occurrence consumed when it exists so it isn't also `added`.
        if (value) {
            const targetProposedIndex = findUnconsumedProposedIndex(proposedIndicesByKey, value, proposedConsumed);
            if (targetProposedIndex !== -1) proposedConsumed.add(targetProposedIndex);
        }
    }

    // Added = proposed occurrences not reached by any original/moved/replaced matching. Added keys are not included in original→proposed.
    for (let i = 0; i < proposedItems.length; i++) {
        const key = proposedKeys[i];
        const item = proposedItems[i];
        if (proposedConsumed.has(i)) continue; // process all proposed occurrences, including duplicate keys
        addedKeys.push(key); // honest per-occurrence additions; `addedKeys` can contain duplicate stable keys
        addedItems.push(cloneValue(item));
        proposedConsumed.add(i);
    }

    // Supplied `added` lists are reported only for keys/items actually in `proposed`; no source invention.
    const suppliedAdded = normalizeKeyList(pick(opts, ['added', 'addedItems', 'add', 'additions'], []), canonicalId);
    for (const key of suppliedAdded) {
        if (findUnconsumedProposedIndex(proposedIndicesByKey, key, proposedConsumed) !== -1 && !addedKeys.includes(key)) addedKeys.push(key);
    }

    // no-shrink checks for this level (count + optional sliceTo). No silent `remove-net` reclassification.
    const oldSliceTo = numOrNull(pick(opts, ['originalSliceTo', 'oldSliceTo', 'sliceToBefore', 'currentSliceTo', 'oldSlice'], null));
    const newSliceTo = numOrNull(pick(opts, ['proposedSliceTo', 'newSliceTo', 'sliceToAfter', 'finalSliceTo', 'newSlice'], null));
    const originalSliceTo = oldSliceTo;
    const proposedSliceTo = newSliceTo;

    const countNoShrink = newCount >= oldCount;
    const sliceNoShrink = oldSliceTo == null || (newSliceTo != null && newSliceTo >= oldSliceTo);
    const noShrink = countNoShrink && sliceNoShrink;
    if (!countNoShrink) {
        factualFindings.push({ type: 'no-shrink', finding: `newCount ${newCount} < oldCount ${oldCount}; shrinking not allowed`, oldCount, newCount });
    }
    if (!sliceNoShrink) {
        const finding = newSliceTo == null
            ? `newSliceTo missing; cannot prove no-shrink against oldSliceTo ${oldSliceTo}`
            : `newSliceTo ${newSliceTo} < oldSliceTo ${oldSliceTo}; shrinking not allowed`;
        factualFindings.push({ type: 'no-shrink', finding, oldSliceTo, newSliceTo });
    }

    const meetsMin = newCount >= minRequired;
    const explicitSourceShortfallReason = pick(opts, ['sourceShortfallReason', 'source_shortfall_reason', 'shortfallReason'], '');
    if (!meetsMin) {
        const shortfallReason = explicitSourceShortfallReason || 'minRequired not met; verified source insufficient or not proven';
        sourceShortfall.push({
            cell: `${id || 'topic'} L${level}`,
            topic: id,
            topicId: id,
            level,
            neededCount: minRequired,
            currentlyFound: newCount,
            minRequired,
            finalCount: newCount,
            reason: shortfallReason,
            verifiedSourcesTried: pick(opts, ['verifiedSourcesTried'], []),
            nextSource: pick(opts, ['nextSource'], 'verified repo-existing source or explicit verified source required; no invention'),
            status: 'source_shortfall',
        });
    } else if (sourceShortfall.length === 0 && explicitSourceShortfallReason) {
        sourceShortfall.push({ reason: explicitSourceShortfallReason, status: 'source_shortfall' });
    }

    let sourceShortfallReason = explicitSourceShortfallReason || '';
    if (!sourceShortfallReason && sourceShortfall.length > 0) {
        sourceShortfallReason = shortfallReasonOf(sourceShortfall[0]) || 'source_shortfall';
    }
    if (!sourceShortfallReason && !meetsMin) sourceShortfallReason = 'minRequired not met; verified source insufficient or not proven';

    // Keep `kept` + `removedNet` key-disjoint; per-occurrence removals remain honest in `removedNetOccurrences` + `removedDetails`.
    const removedNetOccurrences = removedNet.slice();
    const removedNetCount = removedNetOccurrences.length;
    const keptKeys = new Set(kept);
    const removedNetOutput = removedNetOccurrences.filter(key => !key || !keptKeys.has(key));

    // Conditions for conservative overall status.
    const anySourceShortfall = sourceShortfall.length > 0 || pick(opts, ['source_shortfall', 'sourceShortfall', 'source-shortfall'], false) === true;
    const anyUnverifiedKeep = unverifiedKeep.length > 0 || pick(opts, ['unverified_keep', 'unverifiedKeep'], false) === true;
    const anyFactual = factualFindings.length > 0;
    const anySourceLicense = sourceLicenseFindings.length > 0;
    const minNotMet = !meetsMin;
    const partial_progress =
        anySourceShortfall || anyUnverifiedKeep || anyFactual || anySourceLicense || minNotMet || !noShrink ||
        pick(opts, ['partial_progress', 'partialProgress', 'partial'], false) === true;

    // `all_cells_meet_B+` is conservative: caller must assert full scope checked; no issue can hide.
    const allCellsChecked =
        pick(opts, ['allCellsChecked', 'all_cells_checked', 'allCellsMeetBPlusChecked', 'allChecksPassed', 'all_cells_meet_B+_checked'], false) === true ||
        pick(opts, ['allCellsMeetBPlus', 'all_cells_meet_B+', 'allCellsMeetBPlusOption'], false) === true;
    const allCellsMeetBPlus = Boolean(allCellsChecked && meetsMin && noShrink && !partial_progress);
    const status = allCellsMeetBPlus ? 'all_cells_meet_B+' : 'partial_progress';

    const totalBefore = numOrNull(pick(opts, ['totalBefore', 'totalItemsBefore', 'currentTotal', 'oldTotal'], null)) ?? oldCount;
    const totalAfter = numOrNull(pick(opts, ['totalAfter', 'totalItemsAfter', 'finalTotal', 'newTotal'], null)) ?? newCount;
    const currentBaseline = numOrNull(pick(opts, ['currentBaseline', 'baseline', 'oldCountBaseline'], null)) ?? oldCount;
    const finalCount = numOrNull(pick(opts, ['finalCount'], null)) ?? newCount;

    const report = {
        topic: id,
        topicId: id,
        level,
        levelName: pick(opts, ['levelName'], levelName(pick(opts, ['levelData', 'levelInfo'], {}) || {}) || `L${level}`),
        oldCount,
        newCount,
        count: newCount,
        oldItems,
        newItems,
        original: originalSnapshot,
        proposed: proposedSnapshot,
        originalItems: originalSnapshot,
        proposedItems: proposedSnapshot,
        originalToProposed,
        'original→proposed': { ...originalToProposed },
        keep: kept.slice(),
        kept: kept.slice(),
        added: addedKeys.slice(),
        addedKeys: addedKeys.slice(),
        addedItems,
        addedCount: addedKeys.length,
        'remove-net': removedNetOutput.slice(),
        removedNet: removedNetOutput.slice(),
        removedNetOccurrences,
        removedNetCount,
        removedNetDetails: removedDetails,
        removed: removedNetOutput.slice(),
        removedItems: removedDetails.map(d => d.item),
        removeNetDetails: removedDetails,
        replace: replaced.slice(),
        replaced,
        replacedKeys,
        replacements: replaced.slice(),
        'move-up': normalizeList(pick(opts, ['movedUp', 'move-up', 'moveUp', 'movesUp'], [])),
        movedUp: normalizeList(pick(opts, ['movedUp', 'move-up', 'moveUp', 'movesUp'], [])),
        'move-down': normalizeList(pick(opts, ['movedDown', 'move-down', 'moveDown', 'movesDown'], [])),
        movedDown: normalizeList(pick(opts, ['movedDown', 'move-down', 'moveDown', 'movesDown'], [])),
        source_shortfall: sourceShortfall.slice(),
        sourceShortfall: sourceShortfall.slice(),
        unverified_keep: unverifiedKeep.slice(),
        unverifiedKeep: unverifiedKeep.slice(),
        factual: factualFindings.slice(),
        factualFindings,
        'source-license': sourceLicenseFindings.slice(),
        sourceLicenseFindings,
        oldSliceTo,
        newSliceTo,
        originalSliceTo,
        proposedSliceTo,
        minRequired,
        meetsMin,
        currentBaseline,
        finalCount,
        totalBefore,
        totalAfter,
        l1Findings: normalizeList(pick(opts, ['l1Findings', 'l1', 'l1_findings'], [])),
        progressionFindings: normalizeList(pick(opts, ['progressionFindings', 'progression', 'progression_findings'], [])),
        highestFindings: normalizeList(pick(opts, ['highestFindings', 'highest', 'highest_findings'], [])),
        sourceShortfallReason,
        noShrink,
        no_shrink: noShrink,
        shrink: !noShrink,
        status,
        partial_progress,
        'all_cells_meet_B+': allCellsMeetBPlus,
        allCellsMeetBPlus,
    };

    return report;
}

function compareLevelKeys(a, b) {
    const aText = String(a);
    const bText = String(b);
    const aNumber = num(aText);
    const bNumber = num(bText);
    const aNumeric = Number.isFinite(aNumber);
    const bNumeric = Number.isFinite(bNumber);
    if (aNumeric && bNumeric && aNumber !== bNumber) return aNumber - bNumber;
    if (aNumeric && !bNumeric) return -1; // numeric level keys first
    if (!aNumeric && bNumeric) return 1;
    if (aText === bText) return 0;
    return aText < bText ? -1 : aText > bText ? 1 : 0; // deterministic lexicographic fallback
}

function makeTopicDiffReport(topicId, levels, options = {}) {
    const id = String(topicId || options.topicId || options.topic || '').trim();
    const opts = options && typeof options === 'object' ? options : {};
    let levelInputs = [];
    let keyedLevelKeys = []; // for keyed per-level object input; deterministic + numeric when possible

    if (Array.isArray(levels)) levelInputs = levels.slice();
    else if (levels && typeof levels === 'object') {
        // keyed per-level object `{1:{...}, 2:{...}}` or `{levels:[...]}`.
        if (Array.isArray(levels.levels)) levelInputs = levels.levels.slice();
        else {
            keyedLevelKeys = Object.keys(levels).sort(compareLevelKeys);
            levelInputs = keyedLevelKeys.map(key => levels[key]);
        }
    }

    const arrayPairForm =
        pick(opts, ['levelArrayPairs', 'levelPairs', 'arrayPairs', 'pairForm', 'levelPairForm'], false) === true ||
        pick(opts, ['pairForm', 'levelPairForm', 'arrayPairs'], '') === 'original-proposed' ||
        pick(opts, ['pairForm', 'levelPairForm'], '') === 'pair'; // explicit only; bare 2-element arrays are per-level arrays

    const levelReports = levelInputs.map((levelInput, index) => {
        const levelNumber = index + 1;
        const keyedLevelNumber = num(keyedLevelKeys[index]);
        const keyedNumericLevel = Number.isInteger(keyedLevelNumber) && keyedLevelNumber > 0 ? keyedLevelNumber : null;
        let originalInput;
        let proposedInput;
        let perLevelOptions = {};

        if (Array.isArray(levelInput)) {
            // Bare `[item,...]` per-level array means unchanged per-level snapshot.
            // `[original,proposed]` per level is accepted only with explicit `levelArrayPairs` / `levelPairs`, etc.
            if (arrayPairForm && levelInput.length === 2 && Array.isArray(levelInput[0]) && Array.isArray(levelInput[1])) {
                originalInput = levelInput[0];
                proposedInput = levelInput[1];
            } else {
                originalInput = levelInput;
                proposedInput = levelInput;
            }
        } else if (levelInput && typeof levelInput === 'object') {
            const hasOriginalProposed =
                levelInput.original != null || levelInput.proposed != null || levelInput.originalItems != null || levelInput.proposedItems != null ||
                levelInput.oldItems != null || levelInput.newItems != null;
            if (hasOriginalProposed) {
                originalInput = levelInput.original ?? levelInput.originalItems ?? levelInput.oldItems ?? [];
                proposedInput = levelInput.proposed ?? levelInput.proposedItems ?? levelInput.newItems ?? [];
            } else if (Array.isArray(levelInput.items)) {
                originalInput = levelInput.items;
                proposedInput = levelInput.items;
            } else {
                originalInput = levelInput.original ?? levelInput.originalItems ?? levelInput.oldItems ?? [];
                proposedInput = levelInput.proposed ?? levelInput.proposedItems ?? levelInput.newItems ?? [];
            }
            perLevelOptions = { ...levelInput };
            delete perLevelOptions.original;
            delete perLevelOptions.proposed;
            delete perLevelOptions.originalItems;
            delete perLevelOptions.proposedItems;
            delete perLevelOptions.oldItems;
            delete perLevelOptions.newItems;
            delete perLevelOptions.items;
        } else {
            originalInput = [];
            proposedInput = [];
        }

        let minRequiredForLevel = opts.minRequired ?? opts.minRequiredPerLevel ?? opts.minima ?? perLevelOptions.minRequired;
        if (Array.isArray(minRequiredForLevel)) minRequiredForLevel = minRequiredForLevel[index];
        const levelOptions = {
            ...opts,
            ...perLevelOptions,
            level: perLevelOptions.level ?? perLevelOptions.levelNumber ?? keyedNumericLevel ?? levelNumber,
            levelNumber: perLevelOptions.level ?? perLevelOptions.levelNumber ?? keyedNumericLevel ?? levelNumber,
            minRequired: minRequiredForLevel,
            originalSliceTo: perLevelOptions.originalSliceTo ?? perLevelOptions.oldSliceTo ?? opts.originalSliceTo ?? opts.oldSliceTo ?? null,
            proposedSliceTo: perLevelOptions.proposedSliceTo ?? perLevelOptions.newSliceTo ?? opts.proposedSliceTo ?? opts.newSliceTo ?? null,
            oldSliceTo: perLevelOptions.oldSliceTo ?? perLevelOptions.originalSliceTo ?? opts.oldSliceTo ?? opts.originalSliceTo ?? null,
            newSliceTo: perLevelOptions.newSliceTo ?? perLevelOptions.proposedSliceTo ?? opts.newSliceTo ?? opts.proposedSliceTo ?? null,
        };
        if (minRequiredForLevel == null) delete levelOptions.minRequired;
        delete levelOptions.minRequiredPerLevel;
        delete levelOptions.minima;

        return makeDiffReport(id, originalInput, proposedInput, levelOptions);
    });

    const summaryAdded = levelReports.flatMap(lv => lv.added);
    const summaryRemovedNet = levelReports.flatMap(lv => lv.removedNet);
    const summaryReplaced = levelReports.flatMap(lv => lv.replaced);
    const summaryMovedUp = levelReports.flatMap(lv => lv.movedUp);
    const summaryMovedDown = levelReports.flatMap(lv => lv.movedDown);
    const summaryKept = levelReports.flatMap(lv => lv.kept);
    const summarySourceShortfall = levelReports.flatMap(lv => lv.sourceShortfall);
    const summaryUnverifiedKeep = levelReports.flatMap(lv => lv.unverifiedKeep);
    const summaryFactual = levelReports.flatMap(lv => lv.factualFindings);
    const summarySourceLicense = levelReports.flatMap(lv => lv.sourceLicenseFindings);

    const originalToProposed = {};
    for (const lv of levelReports) {
        for (const [key, value] of Object.entries(lv.originalToProposed || {})) {
            if (!hasOwn(originalToProposed, key)) setOwn(originalToProposed, key, value); // per-level maps preserved; no accumulative inference
        }
    }

    const oldCount = levelReports.reduce((sum, lv) => sum + lv.oldCount, 0);
    const newCount = levelReports.reduce((sum, lv) => sum + lv.newCount, 0);
    const totalBefore = numOrNull(opts.totalBefore) ?? oldCount;
    const totalAfter = numOrNull(opts.totalAfter) ?? newCount;
    const meetsMin = levelReports.every(lv => lv.meetsMin);
    const noShrink = levelReports.every(lv => lv.noShrink);
    const partial_progress = levelReports.some(lv => lv.partial_progress) || pick(opts, ['partial_progress', 'partialProgress'], false) === true;
    const allCellsChecked = pick(opts, ['allCellsChecked', 'all_cells_checked', 'allCellsMeetBPlusChecked'], false) === true;
    const allCellsMeetBPlus = Boolean(allCellsChecked && meetsMin && noShrink && !partial_progress);
    const status = allCellsMeetBPlus ? 'all_cells_meet_B+' : 'partial_progress';

    return {
        topic: id,
        topicId: id,
        levels: levelReports,
        perLevel: levelReports.slice(),
        summary: {
            oldCount,
            newCount,
            totalBefore,
            totalAfter,
            added: summaryAdded.slice(),
            removedNet: summaryRemovedNet.slice(),
            replaced: summaryReplaced.slice(),
            movedUp: summaryMovedUp.slice(),
            movedDown: summaryMovedDown.slice(),
            kept: summaryKept.slice(),
            sourceShortfall: summarySourceShortfall.slice(),
            unverifiedKeep: summaryUnverifiedKeep.slice(),
            factualFindings: summaryFactual.slice(),
            sourceLicenseFindings: summarySourceLicense.slice(),
            originalToProposed: { ...originalToProposed },
            'original→proposed': { ...originalToProposed },
            minRequired: levelReports.map(lv => lv.minRequired),
            meetsMin,
            noShrink,
            partial_progress,
            'all_cells_meet_B+': allCellsMeetBPlus,
            allCellsMeetBPlus,
            status,
        },
        added: summaryAdded,
        'remove-net': summaryRemovedNet.slice(),
        removedNet: summaryRemovedNet,
        removed: summaryRemovedNet.slice(),
        replace: summaryReplaced.slice(),
        replaced: summaryReplaced,
        'move-up': summaryMovedUp.slice(),
        movedUp: summaryMovedUp,
        'move-down': summaryMovedDown.slice(),
        movedDown: summaryMovedDown,
        keep: summaryKept.slice(),
        kept: summaryKept,
        source_shortfall: summarySourceShortfall.slice(),
        sourceShortfall: summarySourceShortfall,
        unverified_keep: summaryUnverifiedKeep.slice(),
        unverifiedKeep: summaryUnverifiedKeep,
        factual: summaryFactual.slice(),
        factualFindings: summaryFactual,
        'source-license': summarySourceLicense.slice(),
        sourceLicenseFindings: summarySourceLicense,
        originalToProposed,
        'original→proposed': { ...originalToProposed },
        oldCount,
        newCount,
        count: newCount,
        totalBefore,
        totalAfter,
        totalItemsBefore: totalBefore,
        totalItemsAfter: totalAfter,
        minRequired: levelReports.map(lv => lv.minRequired),
        meetsMin,
        noShrink,
        sourceShortfallReason: summarySourceShortfall.map(shortfallReasonOf).filter(Boolean).join('; '),
        partial_progress,
        'all_cells_meet_B+': allCellsMeetBPlus,
        allCellsMeetBPlus,
        status,
    };
}


module.exports = {
    // Policy constants (re-exported; no shadowing).
    EXEMPT_TOPICS,
    NON_EXEMPT_TOPICS,
    BPLUS_MINIMA,
    CURRENT_BASELINE,
    HIGHEST_NAME,
    GRADE_CEILING,
    ACCUMULATIVE_TOPICS,
    INDEPENDENT_TOPICS,
    // Baseline + snapshot.
    createBaseline,
    snapshot,
    // Validators.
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
    TOPIC_TYPE,
    ADD_VERIFIED_REQUIRED_CHECKS,
    ADD_VERIFIED_ALLOWED_EXTRA_CHECKS,
    REMOVE_NET_REASONS,
    REMOVE_NET_REQUIRED_CHECKS,
    // Internal helpers for later per-topic tasks (non-breaking additions).
    findTopic,
    findTopicEntry,
    iterateTopics,
    isExemptTopic: id => EXEMPT_SET.has(id),
    isNonExemptTopic: id => NON_EXEMPT_SET.has(id),
    _result: result,
};
