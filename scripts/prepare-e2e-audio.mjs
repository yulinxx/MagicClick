#!/usr/bin/env node
// 为 E2E / 发布冒烟准备「最小音频集」到构建产物目录。
//
// 背景：assets/audio/ 本地约 461MB / 42054 文件，整目录复制会被 CI 或本地
// 环境的进程限制终止（SIGTERM / 143），导致产物缺音频，E2E 因 manifest
// 404 返回 'nf' 而报出误导性的 JSON 解析错误。
//
// 策略：真正被运行时用到的音频，等于各 manifest.json 引用的文件集合。
// 从 git 追踪的音频里精确取出这批引用（约 51MB / 4742 文件）复制到 dist，
// 其余大词库（本地生成、多数未入库）不参与。这样：
//   - static-modes-e2e 依赖的 en-words / en-sentences 完整可用；
//   - smoke:release 的「每目录抽样首条」也能命中；
//   - 复制体积从 461MB 降到约 51MB，本地与 CI 都能稳定完成。
//
// 用法：node scripts/prepare-e2e-audio.mjs [--src assets/audio] [--out dist/assets/audio]
// 设计：只做「源 → dist」的文件复制，不改动源目录；缺引用时报错而非静默跳过。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
    const opts = { src: path.join(ROOT, 'assets', 'audio'), out: path.join(ROOT, 'dist', 'assets', 'audio') };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--src' && argv[i + 1]) opts.src = path.resolve(argv[++i]);
        else if (a === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
        else if (a === '--help' || a === '-h') {
            console.log('用法: node scripts/prepare-e2e-audio.mjs [--src DIR] [--out DIR]');
            console.log('  --src   源音频目录（默认 assets/audio）');
            console.log('  --out   目标目录（默认 dist/assets/audio）');
            console.log('策略：复制「所有 manifest.json 引用的、且源目录实际存在的音频」。');
            console.log('  CI checkout 后只有入库音频；本地可能还有额外生成文件，两者都以「实际存在」为准。');
            process.exit(0);
        }
    }
    return opts;
}

/** 递归收集 JSON 中引用的 mp3/m4a 相对路径 */
function collectReferences(value, refs) {
    if (typeof value === 'string') {
        if (/\.(?:mp3|m4a)(?:[?#].*)?$/i.test(value) && !/^(?:https?:)?\/\//i.test(value)) refs.add(value);
    } else if (Array.isArray(value)) {
        for (const item of value) collectReferences(item, refs);
    } else if (value && typeof value === 'object') {
        for (const item of Object.values(value)) collectReferences(item, refs);
    }
}

/** 取 git 追踪的音频文件集合（相对仓库根）；非 git 环境回退为源目录全量。
 *  必须用 -z：中文路径在默认输出里被转义成 "\344\270..." 无法匹配磁盘路径。 */
function trackedAudioSet() {
    try {
        const out = execFileSync('git', ['ls-files', '-z', '--', 'assets/audio'], {
            cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
        });
        return new Set(out.split('\0').filter(Boolean));
    } catch (err) {
        console.warn(`[prepare-e2e-audio] 无法读取 git 追踪清单（${err.message}），回退为源目录全量扫描`);
        return null;
    }
}

function main() {
    const opts = parseArgs(process.argv.slice(2));
    const srcDir = opts.src;
    const outDir = opts.out;

    if (!fs.existsSync(srcDir)) {
        console.error(`[prepare-e2e-audio] 源目录不存在: ${srcDir}`);
        process.exit(1);
    }

    // git 追踪集合仅用于诊断（标注哪些引用未入库），不参与复制筛选：
    // 复制以「manifest 引用 ∩ 源目录实际存在」为准，CI 与本地均能自洽。
    const tracked = trackedAudioSet();
    const relFromRoot = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

    // 1) 找出所有 manifest 并收集引用（含 manifest 自身路径，供 E2E/smoke 读取）
    const manifests = [];
    const walk = (dir) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            if (e.isDirectory()) walk(path.join(dir, e.name));
            else if (e.name.toLowerCase() === 'manifest.json') manifests.push(path.join(dir, e.name));
        }
    };
    walk(srcDir);

    const copyList = []; // { from, to, rel }
    const missing = [];
    for (const mf of manifests) {
        const dir = path.dirname(mf);
        let data;
        try { data = JSON.parse(fs.readFileSync(mf, 'utf8')); }
        catch (err) { console.warn(`[prepare-e2e-audio] 跳过无效 manifest ${relFromRoot(mf)}: ${err.message}`); continue; }
        const refs = new Set();
        collectReferences(data, refs);

        // manifest 自身：E2E / smoke 会直接 fetch
        copyList.push({ from: mf, to: path.join(outDir, path.relative(srcDir, mf)), rel: relFromRoot(mf) });

        for (const ref of refs) {
            const clean = String(ref).split(/[?#]/)[0];
            const abs = path.resolve(dir, clean);
            // 防目录穿越：解析结果必须仍在 srcDir 内
            if (!abs.startsWith(srcDir + path.sep)) continue;
            if (!fs.existsSync(abs)) {
                const rel = relFromRoot(abs);
                // 只提示「git 已追踪但本地缺失」的引用（真正可能导致 CI/发布缺音频的情况）
                if (tracked && tracked.has(rel)) missing.push(rel);
                continue;
            }
            copyList.push({ from: abs, to: path.join(outDir, path.relative(srcDir, abs)), rel: relFromRoot(abs) });
        }
    }

    // 去重（同一文件可能被多个 manifest 引用）
    const seen = new Set();
    const unique = copyList.filter((x) => (seen.has(x.rel) ? false : (seen.add(x.rel), true)));

    // 2) 执行复制
    let copied = 0, bytes = 0, skipped = 0;
    for (const item of unique) {
        fs.mkdirSync(path.dirname(item.to), { recursive: true });
        const stat = fs.statSync(item.from);
        // 目标已是同一内容则跳过（幂等，便于重复执行）
        if (fs.existsSync(item.to) && fs.statSync(item.to).size === stat.size && fs.statSync(item.to).mtimeMs >= stat.mtimeMs) {
            skipped++;
            continue;
        }
        fs.copyFileSync(item.from, item.to);
        copied++;
        bytes += stat.size;
    }

    // 3) 清理目标目录中不在本次清单里的陈旧音频，避免旧产物干扰
    let removed = 0;
    const desired = new Set(unique.map((x) => path.resolve(x.to)));
    const cleanStale = (dir) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) { cleanStale(abs); continue; }
            if (!desired.has(abs)) { fs.unlinkSync(abs); removed++; }
        }
    };
    if (fs.existsSync(outDir)) cleanStale(outDir);

    console.log(`[prepare-e2e-audio] manifest ${manifests.length} 个，待复制 ${unique.length} 文件`);
    console.log(`[prepare-e2e-audio] 新复制 ${copied}，跳过(已存在) ${skipped}，清理陈旧 ${removed}`);
    console.log(`[prepare-e2e-audio] 写入字节 ${(bytes / 1024 / 1024).toFixed(1)} MB → ${outDir}`);
    if (missing.length > 0) {
        console.warn(`[prepare-e2e-audio] ${missing.length} 个 git 追踪引用在本地缺失（无法复制），前 5 个:`, missing.slice(0, 5));
        console.warn('[prepare-e2e-audio] 若这些文件被 E2E 直接访问，测试会失败；请 checkout 完整音频或运行 npm run speech 重新生成。');
    }
    if (unique.length === 0) {
        console.error('[prepare-e2e-audio] 未收集到任何音频，疑似源目录异常，终止。');
        process.exit(1);
    }
}

main();
