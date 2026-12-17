#!/usr/bin/env node
// 校验录音清单引用的文件是否存在、非空，并可按 Git 跟踪集合确认没有“只在本地”的资源。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
    collectAudioReferences,
    listManifestDirectories,
    normalizeAudioPath,
    readAudioIndex
} from './lib/audio-inventory.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_AUDIO_DIR = path.join(ROOT, 'assets', 'audio');

function readTrackedAudioSet() {
    const output = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '--', 'assets/audio'], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
    });
    return new Set(output.split('\0').filter(Boolean).map(normalizeAudioPath));
}

function auditAudioDirectory(audioDir, options = {}) {
    const errors = [];
    const expectedDirectories = options.expectedDirectories || null;
    const trackedSet = options.trackedSet ? new Set([...options.trackedSet].map(normalizeAudioPath)) : null;
    const summary = {
        audioDir,
        manifests: 0,
        references: 0,
        missing: 0,
        empty: 0,
        untracked: 0
    };

    if (!fs.existsSync(audioDir)) {
        errors.push(`Audio directory is missing: ${audioDir}`);
        return { errors, summary };
    }

    if (expectedDirectories) {
        const indexInDir = path.join(audioDir, 'index.json');
        if (!fs.existsSync(indexInDir)) {
            errors.push(`Audio index is missing: ${indexInDir}`);
        } else {
            try {
                const actualIndex = readAudioIndex(audioDir);
                const expectedKey = [...expectedDirectories].sort().join('\n');
                const actualKey = [...actualIndex].sort().join('\n');
                if (expectedKey !== actualKey) {
                    errors.push(`Audio index mismatch: expected ${expectedDirectories.length} directories, found ${actualIndex.length}`);
                }
            } catch (error) {
                errors.push(error.message);
            }
        }
        const found = listManifestDirectories(audioDir);
        const declared = new Set(expectedDirectories);
        for (const directory of expectedDirectories) {
            if (!found.includes(directory)) {
                errors.push(`expected audio manifest is missing: ${directory}/manifest.json`);
            }
        }
        for (const directory of found) {
            if (!declared.has(directory)) {
                errors.push(`undeclared audio manifest: ${directory}/manifest.json (add it to assets/audio/index.json)`);
            }
        }
        if (trackedSet && !trackedSet.has('assets/audio/index.json')) {
            summary.untracked += 1;
            errors.push('assets/audio/index.json: not tracked by git');
        }
    }

    const entries = fs.readdirSync(audioDir, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const manifestPath = path.join(audioDir, entry.name, 'manifest.json');
        if (!fs.existsSync(manifestPath)) continue;

        summary.manifests += 1;
        if (trackedSet) {
            const trackedManifest = `assets/audio/${entry.name}/manifest.json`;
            if (!trackedSet.has(normalizeAudioPath(trackedManifest))) {
                summary.untracked += 1;
                errors.push(`${entry.name}/manifest.json: not tracked by git`);
            }
        }

        let manifest;
        try {
            manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        } catch (error) {
            errors.push(`${entry.name}/manifest.json: invalid JSON (${error.message})`);
            continue;
        }

        const references = collectAudioReferences(manifest);
        summary.references += references.size;

        for (const reference of references) {
            const fullPath = path.resolve(audioDir, entry.name, reference);
            const relativePath = `${entry.name}/${reference}`;
            if (!fullPath.startsWith(`${path.resolve(audioDir)}${path.sep}`)) {
                summary.missing += 1;
                errors.push(`${relativePath}: path escapes the audio directory`);
                continue;
            }
            if (trackedSet) {
                const trackedPath = normalizeAudioPath(`assets/audio/${relativePath}`);
                if (!trackedSet.has(trackedPath)) {
                    summary.untracked += 1;
                    errors.push(`${relativePath}: referenced file is not tracked by git`);
                }
            }
            if (!fs.existsSync(fullPath)) {
                summary.missing += 1;
                errors.push(`${relativePath}: referenced file is missing`);
                continue;
            }
            const stat = fs.statSync(fullPath);
            if (!stat.isFile() || stat.size === 0) {
                summary.empty += 1;
                errors.push(`${relativePath}: file is empty or not a regular file`);
            }
        }
    }

    if (summary.manifests === 0) {
        errors.push(`No audio manifests found under: ${audioDir}`);
    }
    return { errors, summary };
}

function parseCliArgs(argv) {
    let requestedRoot = null;
    let tracked = false;
    for (const arg of argv) {
        if (arg === '--tracked') tracked = true;
        else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
        else if (requestedRoot) throw new Error('Only one audio root may be specified');
        else requestedRoot = arg;
    }
    return { requestedRoot, tracked };
}

function main() {
    let options;
    try {
        options = parseCliArgs(process.argv.slice(2));
    } catch (error) {
        console.error(`AUDIO ERROR: ${error.message}`);
        process.exitCode = 1;
        return;
    }
    if (options.tracked && options.requestedRoot) {
        console.error('AUDIO ERROR: --tracked checks the repository source tree and cannot be combined with a custom root');
        process.exitCode = 1;
        return;
    }

    const audioDir = options.requestedRoot
        ? path.resolve(ROOT, options.requestedRoot, 'assets', 'audio')
        : DEFAULT_AUDIO_DIR;

    let expectedDirectories;
    try {
        expectedDirectories = readAudioIndex(DEFAULT_AUDIO_DIR);
    } catch (error) {
        console.error(`AUDIO ERROR: ${error.message}`);
        process.exitCode = 1;
        return;
    }

    let trackedSet = null;
    if (options.tracked) {
        try {
            trackedSet = readTrackedAudioSet();
        } catch (error) {
            console.error(`AUDIO ERROR: unable to read git tracked files: ${error.message}`);
            process.exitCode = 1;
            return;
        }
    }

    const { errors, summary } = auditAudioDirectory(audioDir, {
        expectedDirectories,
        trackedSet
    });

    if (errors.length > 0) {
        for (const error of errors.slice(0, 50)) console.error(`AUDIO ERROR: ${error}`);
        if (errors.length > 50) console.error(`... and ${errors.length - 50} more errors`);
        console.error(
            `Audio check failed: manifests=${summary.manifests}, references=${summary.references}, `
            + `missing=${summary.missing}, empty=${summary.empty}, untracked=${summary.untracked}`
        );
        process.exitCode = 1;
        return;
    }

    console.log(
        `Audio check passed: manifests=${summary.manifests}, `
        + `unique references=${summary.references}, missing=0, empty=0`
        + (trackedSet ? ', untracked=0' : '')
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { auditAudioDirectory };
