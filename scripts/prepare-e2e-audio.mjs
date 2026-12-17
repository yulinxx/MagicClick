#!/usr/bin/env node
// 为 E2E / 最小发布验证准备音频：以 assets/audio/index.json 为预期目录清单，
// 只复制每个目录的 manifest.json 与其引用的音频文件。
//
// 设计：与完整构建共用同一套清单规则；缺目录、缺 manifest、缺引用都直接失败，
// 不再按“源目录里碰巧有什么”决定产物，避免本地与 CI 构建出不同的音频集。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    collectAudioReferences,
    listManifestDirectories,
    readAudioIndex
} from './lib/audio-inventory.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
    const opts = { src: path.join(ROOT, 'assets', 'audio'), out: path.join(ROOT, 'dist', 'assets', 'audio') };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--src' && argv[i + 1]) opts.src = path.resolve(argv[++i]);
        else if (a === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
        else if (a === '--help' || a === '-h') {
            console.log('用法: node scripts/prepare-e2e-audio.mjs [--src DIR] [--out DIR]');
            console.log('  --src   源音频目录（默认 assets/audio，且必须包含 index.json）');
            console.log('  --out   目标目录（默认 dist/assets/audio）');
            console.log('策略：按 index.json 的预期目录复制 manifest 及其引用的音频；任何缺失都失败。');
            process.exit(0);
        }
    }
    return opts;
}

function main() {
    const opts = parseArgs(process.argv.slice(2));
    const srcDir = path.resolve(opts.src);
    const outDir = path.resolve(opts.out);

    if (!fs.existsSync(srcDir)) {
        console.error(`[prepare-e2e-audio] 源目录不存在: ${srcDir}`);
        process.exit(1);
    }

    let expectedDirs;
    try {
        expectedDirs = readAudioIndex(srcDir);
    } catch (error) {
        console.error(`[prepare-e2e-audio] ${error.message}`);
        process.exit(1);
    }

    const declared = new Set(expectedDirs);
    const errors = [];
    for (const directory of listManifestDirectories(srcDir)) {
        if (!declared.has(directory)) {
            errors.push(`未在 index.json 声明的音频目录: ${directory}/manifest.json`);
        }
    }

    const copyList = []; // { from, to, rel }
    const indexPath = path.join(srcDir, 'index.json');
    copyList.push({ from: indexPath, to: path.join(outDir, 'index.json'), rel: 'assets/audio/index.json' });

    for (const directory of expectedDirs) {
        const manifestPath = path.join(srcDir, directory, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            errors.push(`缺少预期音频清单: ${directory}/manifest.json`);
            continue;
        }
        let manifest;
        try {
            manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        } catch (error) {
            errors.push(`${directory}/manifest.json: 无效 JSON (${error.message})`);
            continue;
        }
        copyList.push({
            from: manifestPath,
            to: path.join(outDir, directory, 'manifest.json'),
            rel: `assets/audio/${directory}/manifest.json`
        });

        for (const reference of collectAudioReferences(manifest)) {
            const clean = String(reference).split(/[?#]/)[0];
            const abs = path.resolve(srcDir, directory, clean);
            if (!abs.startsWith(`${srcDir}${path.sep}`)) {
                errors.push(`${directory}/${reference}: 路径越出音频目录`);
                continue;
            }
            if (!fs.existsSync(abs)) {
                errors.push(`${directory}/${reference}: 引用的录音文件不存在`);
                continue;
            }
            copyList.push({
                from: abs,
                to: path.join(outDir, directory, clean),
                rel: `assets/audio/${directory}/${clean}`
            });
        }
    }

    if (errors.length > 0) {
        for (const error of errors.slice(0, 50)) console.error(`[prepare-e2e-audio] ERROR: ${error}`);
        if (errors.length > 50) console.error(`[prepare-e2e-audio] ... and ${errors.length - 50} more errors`);
        process.exit(1);
    }

    const seen = new Set();
    const unique = copyList.filter((item) => {
        if (seen.has(item.rel)) return false;
        seen.add(item.rel);
        return true;
    });

    let copied = 0;
    let bytes = 0;
    let skipped = 0;
    for (const item of unique) {
        fs.mkdirSync(path.dirname(item.to), { recursive: true });
        const stat = fs.statSync(item.from);
        if (fs.existsSync(item.to) && fs.statSync(item.to).size === stat.size && fs.statSync(item.to).mtimeMs >= stat.mtimeMs) {
            skipped++;
            continue;
        }
        fs.copyFileSync(item.from, item.to);
        copied++;
        bytes += stat.size;
    }

    let removed = 0;
    const desired = new Set(unique.map((item) => path.resolve(item.to)));
    const cleanStale = (dir) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
            const abs = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                cleanStale(abs);
                if (fs.existsSync(abs) && fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
                continue;
            }
            if (!desired.has(abs)) {
                fs.unlinkSync(abs);
                removed++;
            }
        }
    };
    if (fs.existsSync(outDir)) cleanStale(outDir);

    console.log(`[prepare-e2e-audio] 预期目录 ${expectedDirs.length} 个，清单/音频计划 ${unique.length} 文件`);
    console.log(`[prepare-e2e-audio] 新复制 ${copied}，跳过(已存在) ${skipped}，清理陈旧 ${removed}`);
    console.log(`[prepare-e2e-audio] 新写入 ${(bytes / 1024 / 1024).toFixed(1)} MB → ${outDir}`);
}

main();
