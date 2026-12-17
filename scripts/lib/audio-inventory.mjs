// 音频资源目录清单与引用收集：check:audio、构建、E2E 音频准备和发布冒烟共用。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const AUDIO_FILE_RE = /\.(?:mp3|m4a)(?:[?#].*)?$/i;

/** Git 在 Windows/macOS 上可能返回 NFC，而磁盘文件可能是 NFD；比较前统一为 NFC。 */
export function normalizeAudioPath(value) {
    return String(value).normalize('NFC');
}

/** 解析并校验 assets/audio/index.json 内容，返回目录名数组。 */
export function parseAudioIndex(data, label = 'audio index') {
    const directories = data && data.directories;
    if (!Array.isArray(directories) || directories.length === 0) {
        throw new Error(`${label} has no directories array`);
    }
    const seen = new Set();
    for (const directory of directories) {
        if (typeof directory !== 'string' || !directory || directory === '.' || directory === '..'
            || directory.includes('/') || directory.includes('\\')) {
            throw new Error(`${label} has invalid audio directory: ${JSON.stringify(directory)}`);
        }
        if (seen.has(directory)) {
            throw new Error(`${label} has duplicate audio directory: ${directory}`);
        }
        seen.add(directory);
    }
    return [...directories];
}

/** 从音频根目录读取 index.json，返回预期目录名数组。 */
export function readAudioIndex(audioRoot) {
    const indexPath = path.join(audioRoot, 'index.json');
    if (!existsSync(indexPath)) {
        throw new Error(`Audio index is missing: ${indexPath}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(indexPath, 'utf8'));
    } catch (error) {
        throw new Error(`Invalid audio index ${indexPath}: ${error.message}`);
    }
    return parseAudioIndex(parsed, indexPath);
}

/** 递归收集清单中引用的本地音频相对路径（去重）。 */
export function collectAudioReferences(value, references = new Set()) {
    if (typeof value === 'string') {
        if (AUDIO_FILE_RE.test(value) && !/^(?:https?:)?\/\//i.test(value)) {
            references.add(value);
        }
    } else if (Array.isArray(value)) {
        for (const item of value) collectAudioReferences(item, references);
    } else if (value && typeof value === 'object') {
        for (const item of Object.values(value)) collectAudioReferences(item, references);
    }
    return references;
}

/** 返回 audioRoot 下所有含 manifest.json 的子目录名（排序）。 */
export function listManifestDirectories(audioRoot) {
    if (!existsSync(audioRoot)) return [];
    return readdirSync(audioRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(path.join(audioRoot, entry.name, 'manifest.json')))
        .map((entry) => entry.name)
        .sort();
}
