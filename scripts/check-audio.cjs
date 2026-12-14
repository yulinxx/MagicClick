// 校验本地录音清单引用的文件是否存在且非空，避免构建成功但运行时静音。
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_AUDIO_DIR = path.join(ROOT, 'assets', 'audio');
const AUDIO_FILE_RE = /\.(?:mp3|m4a)(?:[?#].*)?$/i;

function collectReferences(value, references) {
    if (typeof value === 'string') {
        if (AUDIO_FILE_RE.test(value) && !/^(?:https?:)?\/\//i.test(value)) {
            references.add(value);
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectReferences(item, references);
        return;
    }
    if (value && typeof value === 'object') {
        for (const item of Object.values(value)) collectReferences(item, references);
    }
}

function auditAudioDirectory(audioDir) {
    const errors = [];
    const summary = {
        audioDir,
        manifests: 0,
        references: 0,
        missing: 0,
        empty: 0
    };

    if (!fs.existsSync(audioDir)) {
        errors.push(`Audio directory is missing: ${audioDir}`);
        return { errors, summary };
    }

    const entries = fs.readdirSync(audioDir, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const manifestPath = path.join(audioDir, entry.name, 'manifest.json');
        if (!fs.existsSync(manifestPath)) continue;

        summary.manifests += 1;
        let manifest;
        try {
            manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        } catch (error) {
            errors.push(`${entry.name}/manifest.json: invalid JSON (${error.message})`);
            continue;
        }

        const references = new Set();
        collectReferences(manifest, references);
        summary.references += references.size;

        for (const reference of references) {
            const fullPath = path.resolve(audioDir, entry.name, reference);
            const relativePath = `${entry.name}/${reference}`;
            if (!fullPath.startsWith(`${path.resolve(audioDir)}${path.sep}`)) {
                summary.missing += 1;
                errors.push(`${relativePath}: path escapes the audio directory`);
                continue;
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

function main() {
    const requestedRoot = process.argv[2];
    const audioDir = requestedRoot
        ? path.resolve(ROOT, requestedRoot, 'assets', 'audio')
        : DEFAULT_AUDIO_DIR;
    const { errors, summary } = auditAudioDirectory(audioDir);

    if (errors.length > 0) {
        for (const error of errors.slice(0, 50)) console.error(`AUDIO ERROR: ${error}`);
        if (errors.length > 50) console.error(`... and ${errors.length - 50} more errors`);
        console.error(
            `Audio check failed: manifests=${summary.manifests}, references=${summary.references}, `
            + `missing=${summary.missing}, empty=${summary.empty}`
        );
        process.exitCode = 1;
        return;
    }

    console.log(
        `Audio check passed: manifests=${summary.manifests}, `
        + `unique references=${summary.references}, missing=0, empty=0`
    );
}

if (require.main === module) main();

module.exports = { auditAudioDirectory };
